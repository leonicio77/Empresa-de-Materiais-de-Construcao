"""
paginas_pci.serializacao
========================
Monta o JSON consumido pelo frontend React (contrato em frontend/src/tipos.ts).

Regras importantes:
    - `configuracao` NUNCA é enviada inteira ao navegador. Cada tipo de bloco
      tem uma whitelist de chaves de apresentação; chaves de consulta
      (auto_model, filtros, campos de datasource…) ficam só no servidor.
    - As consultas usam Prefetch com filtro/ordenação já aplicados, para que
      os serializadores só iterem `.all()` e não disparem N+1.
"""

import logging
import re

from django.db.models import Prefetch
from django.urls import NoReverseMatch, reverse

from paginas_pci.anoty import AnotyDoBlocoIndisponivel, anoty_do_bloco
from paginas_pci.exibicoes import ExibicaoDoBlocoIndisponivel, exibicao_do_bloco
from paginas_pci.formularios import FormularioDoBlocoIndisponivel, formulario_do_bloco
from paginas_pci.models import PALETA_CORES, BlocoAcao, BlocoConteudo, Menu, MenuItem, Pagina

logger = logging.getLogger(__name__)

# Chaves de `configuracao` que o frontend precisa, por tipo de bloco.
_CONFIG_PUBLICA = {
    "texto": ["conteudo"],
    "imagem": ["src", "alt", "legenda"],
    "card": ["conteudo", "icone", "cor"],
    "alerta": ["conteudo", "tipo_alerta"],
    "separador": [],
    "html_raw": ["conteudo"],
    "tabela": ["busca", "editar"],
    "lista_cards": [],
    "kpi": ["icone", "cor", "sufixo"],
    "grafico": ["tipo_grafico", "altura"],
    "registro": [],
    "formulario": ["botao_texto"],  # + "formulario" ou "erro", ver _config_formulario
    "exibicao": [],  # "exibicao" ou "erro" + "editar", ver _config_exibicao
    "anoty": [],  # "anoty" ou "erro", ver _config_anoty
    "extensao": ["nome", "opcoes"],
    "aparelho": [],
}

# Tolerância a dados antigos, gravados com nomes de cor do Tailwind.
_COR_LEGADA = {
    "blue": "azul", "green": "verde", "yellow": "amarelo", "red": "vermelho",
    "purple": "roxo", "cyan": "ciano", "pink": "rosa", "orange": "laranja", "gray": "cinza",
}
_HEX = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")


def _normalizar_cor(cor):
    """Retorna um token de PALETA_CORES ou um hex válido; senão, 'azul'."""
    if not isinstance(cor, str):
        return "azul"
    cor = _COR_LEGADA.get(cor, cor)
    if cor in PALETA_CORES or _HEX.match(cor):
        return cor
    return "azul"


def _config_formulario(bloco):
    """
    O bloco "formulario" não renderiza campos próprios: delega ao
    formulario_pci, cujo formulário (schema + URL de submit) vai embutido
    no JSON da página. Problemas de configuração viram `erro` no bloco,
    sem derrubar a página.
    """
    try:
        return {"formulario": formulario_do_bloco(bloco.configuracao, bloco.secao.pagina.publica)}
    except FormularioDoBlocoIndisponivel as e:
        return {"erro": str(e)}


def _config_exibicao(bloco):
    """
    Como o formulário: o bloco "exibicao" delega ao exibicao_pci, cuja
    exibição (schema + URL de dados) vai embutida no JSON da página.
    """
    try:
        return {"exibicao": exibicao_do_bloco(bloco.configuracao, bloco.secao.pagina.publica)}
    except ExibicaoDoBlocoIndisponivel as e:
        return {"erro": str(e)}


def _config_anoty(bloco):
    """O bloco "anoty" delega ao anoty_pci: só as URLs da API e a aplicação vão no JSON."""
    try:
        return {"anoty": anoty_do_bloco(bloco.configuracao, bloco.secao.pagina.publica)}
    except AnotyDoBlocoIndisponivel as e:
        return {"erro": str(e)}


def _link_editar(bloco, editar):
    """
    {"url", "campo_id", "rotulo"?, "icone"?, "pre_carregar"?} do link de cada
    linha (blocos tabela e exibicao): `editar.pagina` é o slug de uma página
    da mesma aplicação, que abre com ?id=. Slug inválido = sem link.
    `pre_carregar`: formulários de edição da página de destino; a casca
    guarda no aparelho o registro das linhas visíveis (edição sem internet).
    """
    if not isinstance(editar, dict) or not editar.get("pagina"):
        return None
    url = _url_da_pagina(bloco, editar["pagina"])
    if url is None:
        return None
    link = {"url": url, "campo_id": editar.get("campo_id", "id")}
    for chave in ("rotulo", "icone"):
        valor = editar.get(chave)
        if isinstance(valor, str) and valor.strip():
            link[chave] = valor.strip()
    registros = _formularios_de_edicao(bloco, editar["pagina"])
    if registros:
        link["pre_carregar"] = registros
    return link


def _formularios_de_edicao(bloco, slug):
    """[{"slug", "registro_url"}] dos formulários de edição da página `slug`, se ela abre offline."""
    pagina = Pagina.objects.filter(
        aplicacao_id=bloco.secao.pagina.aplicacao_id, slug=slug, ativo=True, disponivel_offline=True,
    ).first()
    if pagina is None:
        return []
    registros = []
    blocos = BlocoConteudo.objects.filter(
        secao__pagina=pagina, secao__visivel=True, visivel=True, tipo="formulario",
    ).order_by("secao__ordem", "ordem")
    for alvo in blocos:
        try:
            formulario = formulario_do_bloco(alvo.configuracao, pagina.publica)
        except FormularioDoBlocoIndisponivel:
            continue
        if formulario.get("permite_edicao"):
            registros.append({"slug": formulario["slug"], "registro_url": formulario["registro_url"]})
    return registros


def _url_da_pagina(bloco, slug):
    """URL de uma página da mesma aplicação do bloco, ou None se o slug não existe como rota."""
    try:
        return reverse(
            "paginas-pagina",
            kwargs={"app_slug": bloco.secao.pagina.aplicacao.slug, "pagina_slug": slug},
        )
    except NoReverseMatch:
        return None


def _apos_salvar(bloco, apos_salvar):
    """
    {"url", "campo_id"?} do bloco formulário: depois de um envio confirmado
    pelo servidor, a casca abre `url?id=<resposta[campo_id]>` (sem campo_id,
    só `url`). Slug inválido = sem destino (fica na página, como antes).
    """
    if not isinstance(apos_salvar, dict) or not isinstance(apos_salvar.get("pagina"), str):
        return None
    url = _url_da_pagina(bloco, apos_salvar["pagina"].strip())
    if url is None:
        return None
    destino = {"url": url}
    campo_id = apos_salvar.get("campo_id")
    if isinstance(campo_id, str) and campo_id.strip():
        destino["campo_id"] = campo_id.strip()
    return destino


def _id_preenche(bloco, formulario, id_preenche):
    """
    Campo do mestre que o ?id= da página preenche num formulário de criação
    (sem edição). Valor que não é um campo do mestre = ignorado (e no log).
    """
    if id_preenche is None or not formulario:
        return None
    nome = id_preenche.strip() if isinstance(id_preenche, str) else ""
    campos = {c.get("name") for c in formulario.get("schema", {}).get("fields", [])}
    if nome and nome in campos:
        return nome
    logger.warning(
        "paginas_pci: bloco %s com id_preenche inválido (%r): não é um campo do formulário.",
        bloco.pk, id_preenche,
    )
    return None


def _config_publica(bloco):
    config = bloco.configuracao or {}
    publica = {k: config[k] for k in _CONFIG_PUBLICA.get(bloco.tipo, []) if k in config}
    if bloco.tipo in ("card", "kpi"):
        publica["cor"] = _normalizar_cor(config.get("cor"))
    if bloco.tipo == "formulario":
        publica.update(_config_formulario(bloco))
        apos_salvar = _apos_salvar(bloco, config.get("apos_salvar"))
        if apos_salvar:
            publica["apos_salvar"] = apos_salvar
        id_preenche = _id_preenche(bloco, publica.get("formulario"), config.get("id_preenche"))
        if id_preenche:
            publica["id_preenche"] = id_preenche
    if bloco.tipo == "exibicao":
        publica.update(_config_exibicao(bloco))
    if bloco.tipo == "anoty":
        publica.update(_config_anoty(bloco))
    if bloco.tipo in ("tabela", "exibicao"):
        editar = _link_editar(bloco, config.get("editar"))
        if editar:
            publica["editar"] = editar
    return publica


# ──────────────────────────────────────────────
# Querysets com prefetch
# ──────────────────────────────────────────────

def secoes_da_pagina(pagina):
    """Seções visíveis com blocos visíveis e ações, tudo pré-carregado e ordenado."""
    blocos = BlocoConteudo.objects.filter(visivel=True).order_by("ordem").prefetch_related(
        Prefetch("acoes", queryset=BlocoAcao.objects.order_by("ordem"))
    )
    return (
        pagina.secoes.filter(visivel=True)
        .order_by("ordem")
        .prefetch_related(Prefetch("blocos", queryset=blocos))
    )


def itens_do_menu(menu):
    """Itens raiz ativos com sub-itens ativos; páginas vinculadas pré-carregadas."""
    sub_itens = MenuItem.objects.filter(ativo=True).select_related("pagina__aplicacao").order_by("ordem")
    return (
        menu.itens.filter(ativo=True, menu_pai__isnull=True)
        .select_related("pagina__aplicacao")
        .prefetch_related(Prefetch("sub_itens", queryset=sub_itens))
        .order_by("ordem")
    )


# ──────────────────────────────────────────────
# Serializadores
# ──────────────────────────────────────────────

def _url_da_acao(acao, aplicacao):
    """
    link_pagina aceita um slug de página da mesma aplicação (resolvido via
    reverse, respeitando FORCE_SCRIPT_NAME) ou uma URL já pronta.
    datasource não gera URL — o nome do datasource vai no POST.
    """
    if acao.tipo_acao == "datasource":
        return ""
    destino = acao.url_destino or ""
    if acao.tipo_acao == "link_pagina" and destino and "/" not in destino:
        try:
            return reverse(
                "paginas-pagina",
                kwargs={"app_slug": aplicacao.slug, "pagina_slug": destino},
            )
        except NoReverseMatch:
            return destino
    return destino


def serializar_acao(acao, aplicacao):
    return {
        "rotulo": acao.rotulo,
        "icone": acao.icone,
        "tipo_acao": acao.tipo_acao,
        "url": _url_da_acao(acao, aplicacao),
        "datasource": acao.url_destino if acao.tipo_acao == "datasource" else "",
        "variante": acao.variante,
        "css_classes": acao.css_classes,
    }


def serializar_bloco(bloco, aplicacao):
    return {
        "id": bloco.pk,
        "tipo": bloco.tipo,
        "titulo": bloco.titulo,
        "subtitulo": bloco.subtitulo,
        "css_classes": bloco.css_classes,
        "dinamico": bool(bloco.is_dinamico),
        "config": _config_publica(bloco),
        "acoes": [serializar_acao(a, aplicacao) for a in bloco.acoes.all()],
    }


def serializar_secao(secao, aplicacao):
    return {
        "id": secao.pk,
        "titulo": secao.titulo,
        "subtitulo": secao.subtitulo,
        "colunas": [1] if secao.layout_colunas == "abas" else [int(p) for p in secao.layout_colunas.split("-")],
        "abas": secao.layout_colunas == "abas",
        "css_classes": secao.css_classes,
        "blocos": [serializar_bloco(b, aplicacao) for b in secao.blocos.all()],
    }


def _permissao_do_item(item):
    """A do item; sem ela, a da página vinculada (se não for pública)."""
    if item.permissao:
        return item.permissao
    if item.pagina_id and not item.pagina.publica:
        return item.pagina.permissao
    return ""


def _serializar_item_menu(item, pagina_atual):
    return {
        "titulo": item.titulo,
        "icone": item.icone,
        "url": item.get_url(),
        "externo": item.is_externo,
        "ativo": pagina_atual is not None and item.pagina_id == pagina_atual.pk,
        "permissao": _permissao_do_item(item),
        "fixo_celular": item.fixo_celular,
    }


def serializar_menu(menu, pagina_atual=None):
    if not menu:
        return {"titulo": "", "itens": []}
    itens = []
    for item in itens_do_menu(menu):
        data = _serializar_item_menu(item, pagina_atual)
        data["sub_itens"] = [_serializar_item_menu(s, pagina_atual) for s in item.sub_itens.all()]
        itens.append(data)
    return {"titulo": menu.titulo, "itens": itens}


def serializar_menus(aplicacao, pagina_atual=None):
    """Um menu por local ("principal", "registrar"); local sem menu ativo vem vazio."""
    ativos = {}
    for m in aplicacao.menus.filter(ativo=True):
        ativos.setdefault(m.local, m)  # o primeiro vence, como em api_menu
    return {local: serializar_menu(ativos.get(local), pagina_atual) for local, _ in Menu.LOCAL_CHOICES}


def serializar_pagina_resumo(pagina):
    return {
        "id": pagina.pk,
        "slug": pagina.slug,
        "titulo": pagina.titulo,
        "descricao_barra_titulo": pagina.descricao_barra_titulo or pagina.titulo,
        "meta_description": pagina.meta_description,
        "icone": pagina.icone,
        "url": pagina.get_absolute_url(),
        "modo": pagina.modo,
        "publica": pagina.publica,
        # A casca confere no aparelho antes de mostrar a página guardada offline.
        "permissao": pagina.permissao,
    }


def serializar_pagina_completa(aplicacao, pagina):
    """Tudo o que o React precisa para montar a página (navbar + conteúdo)."""
    primeira = aplicacao.paginas.filter(ativo=True).order_by("ordem", "titulo").first()
    return {
        "aplicacao": {
            "slug": aplicacao.slug,
            "nome": aplicacao.nome,
            "icone": aplicacao.icone,
            "cor_primaria": aplicacao.cor_primaria,
            "url_inicio": primeira.get_absolute_url() if primeira else pagina.get_absolute_url(),
        },
        "pagina": serializar_pagina_resumo(pagina),
        "menus": serializar_menus(aplicacao, pagina),
        "secoes": [serializar_secao(s, aplicacao) for s in secoes_da_pagina(pagina)],
    }


def acoes_permitidas(bloco):
    """
    Nomes de datasource que um POST em /acao/<bloco_id>/ pode disparar:
    as ações do tipo datasource do bloco. (O submit de formulário vai para
    o formulario_pci, não para cá.)
    """
    return {a.url_destino for a in bloco.acoes.all() if a.tipo_acao == "datasource" and a.url_destino}
