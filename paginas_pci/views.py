"""
paginas_pci.views
=================
Views do módulo de páginas reutilizável do PCI.

Shell (Django) + renderização no cliente (React, ver frontend/):
    pagina_view         — Autentica, monta o <head> e embute o JSON da página;
                          o bundle React renderiza navbar, seções e blocos
    service_worker_view — Service Worker (plugin ou autônomo) na raiz do serviço

Endpoints API REST:
    api_paginas_list    — Lista páginas ativas de uma aplicação
    api_pagina_detalhe  — JSON completo de uma página (mesmo do shell)
    api_menu            — Estrutura do menu com dropdowns
    api_bloco_dados     — Dados dinâmicos de um bloco (datasource ou auto-query)
    api_bloco_acao      — Executa ação (botão datasource) de um bloco (POST)
    api_sw_manifest     — URLs de uma aplicação para pré-cache
    api_sw_indice       — URLs de todas as aplicações (usado pelo Service Worker)
    api_csrf            — Token CSRF novo (fila offline de formulários)
    api_eu              — Dados de quem está usando (casca)
    api_preparar        — O que o aparelho baixa para usar sem internet
"""

import json
import logging

from django.apps import apps
from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404, render
from django.templatetags.static import static
from django.urls import NoReverseMatch, reverse
from django.utils.module_loading import import_string
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from paginas_pci import auto_datasource, bundle, registry
from paginas_pci.dono import gravar_cookie_dono
from paginas_pci.anoty import prefixo_api_anoty
from paginas_pci.exibicoes import prefixo_api_exibicao
from paginas_pci.formularios import FormularioDoBlocoIndisponivel, formulario_do_bloco
from paginas_pci.models import Aplicacao, BlocoConteudo, Pagina
from paginas_pci.permissoes import permissoes_do_usuario, pode_ver_pagina
from paginas_pci.serializacao import (
    _config_publica,
    acoes_permitidas,
    serializar_menu,
    serializar_pagina_completa,
    serializar_pagina_resumo,
)

logger = logging.getLogger(__name__)

# Placeholder de slug usado para gerar templates de URL via reverse().
_APP_PLACEHOLDER = "__app__"


def _urls_frontend():
    """
    Templates de URL resolvidos com reverse() — cada serviço PCI é montado
    num subpath diferente (FORCE_SCRIPT_NAME), então nada é hardcoded no JS.
    """
    return {
        "dados": reverse("paginas-bloco-dados", kwargs={"bloco_id": 0}),
        "acao": reverse("paginas-bloco-acao", kwargs={"bloco_id": 0}),
        "csrf": reverse("paginas-csrf"),
        "eu": reverse("paginas-eu"),
        "preparar": reverse("paginas-preparar"),
    }


# ──────────────────────────────────────────────
# SHELL — Renderização da Página
# ──────────────────────────────────────────────

def pagina_view(request, app_slug, pagina_slug):
    """
    GET /<app_slug>/<pagina_slug>/

    Renderiza o shell HTML: <head> (título, meta, bundle) e o JSON da página
    em <script type="application/json">. O React monta a partir desse JSON,
    sem requisição extra.
    """
    aplicacao = get_object_or_404(Aplicacao, slug=app_slug, ativo=True)
    pagina = get_object_or_404(Pagina, aplicacao=aplicacao, slug=pagina_slug, ativo=True)

    if not pagina.publica and not request.user.is_authenticated:
        from django.contrib.auth.views import redirect_to_login
        return redirect_to_login(request.get_full_path())

    if not pode_ver_pagina(request.user, pagina):
        raise PermissionDenied("Sem permissão para esta página.")

    barra_titulo = pagina.descricao_barra_titulo or pagina.titulo
    if aplicacao.descricao_barra_titulo:
        barra_titulo = f"{barra_titulo} — {aplicacao.descricao_barra_titulo}"

    assets = bundle.entrada()
    context = {
        "aplicacao": aplicacao,
        "pagina": pagina,
        "barra_titulo": barra_titulo,
        "dados_pagina": {
            **serializar_pagina_completa(aplicacao, pagina),
            "urls": _urls_frontend(),
            "offline_dias": _offline_dias(),
        },
        # Nome do Vite (sem o hash do ManifestStaticFilesStorage): é o que os
        # chunks importam; com outro nome o navegador carregaria o bundle duas vezes.
        "bundle_js": _url_do_vite(assets["js"]) if assets else "",
        "bundle_css": [static(c) for c in assets["css"]] if assets else [],
        "registrar_sw": getattr(settings, "PAGINAS_PCI_SERVICE_WORKER", False),
    }
    response = render(request, "paginas_pci/pagina.html", context)
    # O Service Worker só cacheia navegações marcadas com este header. Página
    # com permissão também é marcada: o cache é do aparelho, não do usuário,
    # então a casca confere a permissão no aparelho (cópia do /eu/ do dono
    # atual) antes de mostrar a página guardada. Quem não pode recebe 403
    # acima, e o SW não guarda o 403.
    if pagina.disponivel_offline:
        response["X-Paginas-PCI"] = "1"
    # Dono dos dados salvos no aparelho num cookie, não no HTML: o HTML
    # cacheado pelo SW ficaria com o usuário de quando foi salvo.
    gravar_cookie_dono(request, response)
    return response


def _offline_dias():
    """Por quantos dias a cópia do /eu/ no aparelho vale para abrir página com permissão offline (0 = sem limite)."""
    return int(getattr(settings, "PAGINAS_PCI_OFFLINE_DIAS", 7))


def _paginas_offline():
    """Páginas que o SW pode guardar (ativas e marcadas como disponíveis sem internet)."""
    return Pagina.objects.filter(
        ativo=True, aplicacao__ativo=True, disponivel_offline=True,
    ).select_related("aplicacao")


def _caminhos_para_o_usuario(paginas, usuario):
    """URLs das páginas sem permissão e das com permissão que `usuario` pode abrir."""
    return sorted(p.get_absolute_url() for p in paginas if pode_ver_pagina(usuario, p))


def service_worker_view(request):
    """
    GET /paginas-pci-sw.js[?autonomo=1]

    Servido por view (e não de /static/) para que o escopo padrão do SW seja a
    raiz do serviço, cobrindo as páginas. Funciona como plugin, importado via
    importScripts() no SW da app hospedeira, ou como SW autônomo (?autonomo=1).
    As URLs vêm de reverse()/static().
    """
    urls = _urls_frontend()
    paginas = list(_paginas_offline())
    # Só os caminhos: o código da permissão fica fora do script (público).
    caminhos = sorted(p.get_absolute_url() for p in paginas if not p.permissao)
    restritos = sorted(p.get_absolute_url() for p in paginas if p.permissao)
    context = {
        "cache_versao": bundle.versao(),
        "caminhos_paginas": json.dumps(caminhos),
        "caminhos_restritos": json.dumps(restritos),
        "indice_url": reverse("paginas-sw-indice"),
        "prefixo_api": reverse("paginas-list", kwargs={"app_slug": _APP_PLACEHOLDER}).removesuffix(f"{_APP_PLACEHOLDER}/"),
        "prefixo_dados": urls["dados"].removesuffix("0/"),
        "prefixo_acao": urls["acao"].removesuffix("0/"),
        "prefixo_bundle": static(bundle.DIRETORIO_STATIC + "/"),
        "prefixo_csrf": urls["csrf"],
        # Dados do usuário (nome, setor, menu): nunca do cache, senão quem entra
        # depois no mesmo aparelho veria os do anterior.
        "url_eu": urls["eu"],
        # O que o aparelho baixa depende do usuário: também sempre rede.
        "url_preparar": urls["preparar"],
        # Dados/CSV do exibicao_pci (bloco "exibicao"): também sempre rede.
        "prefixo_exibicao": prefixo_api_exibicao(),
        # API do anoty_pci (bloco "anoty"): sempre rede; o ANÓTY guarda o que precisa no IndexedDB dele.
        "prefixo_anoty": prefixo_api_anoty(),
        "codigo_fila": bundle.codigo_fila_sw(),
    }
    response = render(request, "paginas_pci/sw.js", context, content_type="application/javascript")
    response["Cache-Control"] = "no-cache"
    return response


# ──────────────────────────────────────────────
# API — Token CSRF (fila offline de formulários)
# ──────────────────────────────────────────────

@require_GET
@ensure_csrf_cookie
def api_csrf(request):
    """
    GET /api/paginas/csrf/

    Token CSRF novo para a fila offline reenviar formulários. O SW não lê
    cookies, e o <meta> de uma página servida do cache pode ser anterior ao
    login (o Django troca o segredo no login). Nunca cacheado.
    """
    response = JsonResponse({"csrf": get_token(request)})
    response["Cache-Control"] = "no-store"
    return response


# ──────────────────────────────────────────────
# API — Páginas
# ──────────────────────────────────────────────

def _aplicacao_ou_404(app_slug):
    try:
        return Aplicacao.objects.get(slug=app_slug, ativo=True), None
    except Aplicacao.DoesNotExist:
        return None, Response(
            {"erro": f"Aplicação '{app_slug}' não encontrada."},
            status=status.HTTP_404_NOT_FOUND,
        )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def api_paginas_list(request, app_slug):
    """
    GET /api/paginas/<app_slug>/

    Lista páginas ativas da aplicação (metadata para cache/menu).
    """
    aplicacao, erro = _aplicacao_ou_404(app_slug)
    if erro:
        return erro
    paginas = aplicacao.paginas.filter(ativo=True).order_by("ordem")
    return Response([serializar_pagina_resumo(p) for p in paginas if pode_ver_pagina(request.user, p)])


@api_view(["GET"])
@permission_classes([AllowAny])
def api_pagina_detalhe(request, app_slug, pagina_slug):
    """
    GET /api/paginas/<app_slug>/paginas/<pagina_slug>/

    JSON completo da página — o mesmo que o shell embute no HTML.
    Páginas não públicas exigem autenticação.
    """
    aplicacao, erro = _aplicacao_ou_404(app_slug)
    if erro:
        return erro
    try:
        pagina = aplicacao.paginas.get(slug=pagina_slug, ativo=True)
    except Pagina.DoesNotExist:
        return Response({"erro": "Página não encontrada."}, status=status.HTTP_404_NOT_FOUND)

    if not pagina.publica and not request.user.is_authenticated:
        return Response({"erro": "Autenticação necessária."}, status=status.HTTP_401_UNAUTHORIZED)

    if not pode_ver_pagina(request.user, pagina):
        return Response({"erro": "Sem permissão para esta página."}, status=status.HTTP_403_FORBIDDEN)

    return Response({**serializar_pagina_completa(aplicacao, pagina), "urls": _urls_frontend()})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def api_menu(request, app_slug):
    """
    GET /api/paginas/<app_slug>/menu/

    Retorna a estrutura do menu ativo com dropdowns (2 níveis).
    """
    aplicacao, erro = _aplicacao_ou_404(app_slug)
    if erro:
        return erro
    return Response(serializar_menu(aplicacao.menus.filter(ativo=True, local="principal").first()))


# ──────────────────────────────────────────────
# API — Quem está usando (casca)
# ──────────────────────────────────────────────

def _contexto_do_usuario(request):
    """Gancho PAGINAS_PCI_CONTEXTO da app (ex.: setor ativo). Erro no gancho não derruba a casca."""
    caminho = getattr(settings, "PAGINAS_PCI_CONTEXTO", "")
    if not caminho:
        return None
    try:
        return import_string(caminho)(request)
    except Exception:
        logger.exception("paginas_pci: erro no gancho PAGINAS_PCI_CONTEXTO (%s).", caminho)
        return None


def _url_sair():
    try:
        return reverse(getattr(settings, "PAGINAS_PCI_URL_SAIR", "logout"))
    except NoReverseMatch:
        return ""


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def api_eu(request):
    """
    GET /api/paginas/eu/

    Dados de quem está usando, para a casca: nome, permissões, contexto
    (setor) e URL de sair. Fora do HTML da página porque o Service Worker
    guarda o HTML igual para todos. Nunca cacheado.

    `superusuario` significa "vê tudo" (superusuário, ou pci_auth com
    EXIGIR_PERMISSOES desligado); então `permissoes` vai vazia. O nome do campo
    fica para não mudar o contrato do frontend.
    """
    usuario = request.user
    ve_tudo, permissoes = permissoes_do_usuario(usuario)
    response = Response({
        "nome": usuario.get_full_name() or usuario.get_username(),
        "superusuario": ve_tudo,
        "permissoes": permissoes,
        "contexto": _contexto_do_usuario(request),
        "url_sair": _url_sair(),
    })
    response["Cache-Control"] = "no-store"
    return response


# ──────────────────────────────────────────────
# API — Dados Dinâmicos de um Bloco
# ──────────────────────────────────────────────

@api_view(["GET"])
@permission_classes([IsAuthenticated])
def api_bloco_dados(request, bloco_id):
    """
    GET /api/paginas/dados/<bloco_id>/?busca=...&pagina=1

    Retorna os dados dinâmicos de um bloco (tabela, KPI, gráfico).
    Usa datasource registrado ou auto-query.
    Numa página aberta com ?id=, o frontend repassa o `id` (o datasource lê
    request.GET["id"]: página de detalhe).
    """
    try:
        bloco = BlocoConteudo.objects.select_related(
            "secao__pagina__aplicacao"
        ).get(pk=bloco_id, visivel=True)
    except BlocoConteudo.DoesNotExist:
        return Response(
            {"erro": "Bloco não encontrado."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if not pode_ver_pagina(request.user, bloco.secao.pagina):
        return Response({"erro": "Sem permissão para esta página."}, status=status.HTTP_403_FORBIDDEN)

    config = bloco.configuracao or {}

    try:
        if bloco.datasource:
            # Datasource registrado manualmente
            dados = registry.obter_dados(bloco.datasource, request, config)
        elif config.get("auto_model"):
            # Auto-query baseado na configuração
            dados = auto_datasource.executar_auto_query(bloco.tipo, request, config)
        else:
            return Response(
                {"erro": "Bloco sem datasource ou auto_model configurado."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(dados)

    except PermissionError as e:
        return Response({"erro": str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as e:
        return Response({"erro": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        logger.exception("paginas_pci: erro ao obter dados do bloco %d.", bloco_id)
        return Response(
            {"erro": f"Erro interno: {str(e)}"},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


# ──────────────────────────────────────────────
# API — Executar Ação de um Bloco
# ──────────────────────────────────────────────

@api_view(["POST"])
@permission_classes([IsAuthenticated])
def api_bloco_acao(request, bloco_id):
    """
    POST /api/paginas/acao/<bloco_id>/
    Body: { "acao": "nome_da_acao", "dados": { ... } }

    Executa uma ação associada a um bloco (botão BlocoAcao do tipo
    datasource). Só aceita datasources vinculados ao próprio bloco — o
    cliente não pode disparar um datasource arbitrário pelo nome.
    Submit de formulário não passa por aqui: vai para o formulario_pci.
    """
    try:
        bloco = (
            BlocoConteudo.objects.select_related("secao__pagina")
            .prefetch_related("acoes")
            .get(pk=bloco_id, visivel=True)
        )
    except BlocoConteudo.DoesNotExist:
        return Response(
            {"erro": "Bloco não encontrado."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if not pode_ver_pagina(request.user, bloco.secao.pagina):
        return Response({"erro": "Sem permissão para esta página."}, status=status.HTTP_403_FORBIDDEN)

    nome_acao = request.data.get("acao", "").strip()
    dados = request.data.get("dados", {})

    if not nome_acao:
        return Response(
            {"erro": "O campo 'acao' é obrigatório."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if nome_acao not in acoes_permitidas(bloco):
        return Response(
            {"erro": f"Ação '{nome_acao}' não pertence a este bloco."},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        resultado = registry.obter_dados(nome_acao, request, {
            "dados": dados,
            "bloco_id": bloco_id,
            "tipo": "acao",
        })
        return Response({"sucesso": True, "resultado": resultado}, status=status.HTTP_201_CREATED)
    except ValueError as e:
        return Response({"erro": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        logger.exception("paginas_pci: erro ao executar ação do bloco %d.", bloco_id)
        return Response(
            {"erro": f"Erro interno: {str(e)}"},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


# ──────────────────────────────────────────────
# API — Service Worker Manifest
# ──────────────────────────────────────────────

@api_view(["GET"])
@permission_classes([AllowAny])
def api_sw_manifest(request, app_slug):
    """
    GET /api/paginas/sw-manifest/<app_slug>/

    Retorna lista de URLs que o Service Worker deve cachear:
    páginas, API de menu e todos os arquivos do bundle React.
    """
    aplicacao, erro = _aplicacao_ou_404(app_slug)
    if erro:
        return erro

    paginas = aplicacao.paginas.filter(ativo=True, disponivel_offline=True)
    urls = _caminhos_para_o_usuario(paginas, request.user)
    urls.append(reverse("paginas-menu", kwargs={"app_slug": app_slug}))

    return Response({
        "app": app_slug,
        "paginas": urls,
        "assets": _urls_dos_assets(),
        "versao": bundle.versao(),
    })


@api_view(["GET"])
@permission_classes([AllowAny])
def api_sw_indice(request):
    """
    GET /api/paginas/sw-manifest/

    Índice usado pelo Service Worker no pré-cache: as páginas offline do
    serviço (de todas as aplicações) que quem pede pode abrir — o SW o busca
    com a sessão — e os arquivos do bundle.
    """
    return Response({
        "paginas": _caminhos_para_o_usuario(_paginas_offline(), request.user),
        "assets": _urls_dos_assets(),
        "versao": bundle.versao(),
    })


def _url_do_vite(arquivo):
    """
    URL do arquivo pelo nome que o Vite deu (já com hash de conteúdo). Com
    ManifestStaticFilesStorage, static() devolve main-X.<hash>.js; o original
    também é coletado e servido, e é o nome que os imports entre chunks usam.
    """
    url = static(arquivo)
    return url.rsplit("/", 1)[0] + "/" + arquivo.rsplit("/", 1)[1]


def _urls_dos_assets():
    """
    URLs do bundle para pré-cache. O JS (entrada e chunks) vai pelo nome do
    Vite, que é o que o shell carrega e os chunks importam (_url_do_vite); o
    resto, pelo static(), como o CSS do shell.
    """
    urls = []
    for arquivo in bundle.todos_os_arquivos():
        urls.append(_url_do_vite(arquivo) if arquivo.endswith(".js") else static(arquivo))
    return urls


# ──────────────────────────────────────────────
# API — Preparar o aparelho para uso sem internet
# ──────────────────────────────────────────────

def _endpoints_de_opcoes(schema):
    """Endpoints de opções (campos FK/M2M, também nas linhas) de um schema do formulario_pci."""
    encontrados = set()
    if isinstance(schema, dict):
        fk = schema.get("fk")
        if isinstance(fk, dict) and isinstance(fk.get("endpoint"), str):
            encontrados.add(fk["endpoint"])
        for valor in schema.values():
            encontrados |= _endpoints_de_opcoes(valor)
    elif isinstance(schema, list):
        for valor in schema:
            encontrados |= _endpoints_de_opcoes(valor)
    return encontrados


# Blocos de dados que o aparelho baixa ao preparar, com os parâmetros da
# primeira abertura (os mesmos do useBlocoDados: a chave do cache depende deles).
# "registro" só entra no detalhe (depende do ?id= da página).
_PARAMS_INICIAIS_DO_BLOCO = {"tabela": {"pagina": "1"}, "lista_cards": {}, "kpi": {}, "grafico": {}}


def _exibicao_baixavel(slug, usuario):
    """A exibição vai para o aparelho: ativa, com limite offline e permitida ao usuário."""
    from exibicao_pci.consulta import limite_offline
    from exibicao_pci.models import Exibicao
    from exibicao_pci.permissoes import pode

    exibicao = Exibicao.objects.filter(slug=slug, ativo=True).first()
    if exibicao is None or limite_offline(exibicao) == 0:
        return False
    return not exibicao.permissao or pode(usuario, exibicao.permissao)


def _blocos_visiveis(pagina):
    return BlocoConteudo.objects.filter(
        secao__pagina=pagina, secao__visivel=True, visivel=True,
    ).select_related("secao__pagina__aplicacao").order_by("secao__ordem", "ordem")


def _detalhe_para_preparar(bloco, usuario):
    """
    Dados da página que o link da linha (`editar`) abre com ?id=, se ela abre
    offline e o usuário pode vê-la: {"blocos": [{"id", "params"}], "exibicoes":
    [dados_url]}. A casca baixa isso para as primeiras linhas da cópia.
    """
    slug = ((bloco.configuracao or {}).get("editar") or {}).get("pagina")
    pagina = Pagina.objects.filter(
        aplicacao_id=bloco.secao.pagina.aplicacao_id, slug=slug, ativo=True, disponivel_offline=True,
    ).first() if slug else None
    if pagina is None or not pode_ver_pagina(usuario, pagina):
        return None
    blocos, exibicoes = [], []
    for alvo in _blocos_visiveis(pagina):
        if alvo.tipo == "exibicao":
            embutida = _config_publica(alvo).get("exibicao")
            if embutida and _exibicao_baixavel(embutida["slug"], usuario):
                exibicoes.append(embutida["dados_url"])
        elif alvo.is_dinamico and (alvo.tipo == "registro" or alvo.tipo in _PARAMS_INICIAIS_DO_BLOCO):
            blocos.append({"id": alvo.pk, "params": _PARAMS_INICIAIS_DO_BLOCO.get(alvo.tipo, {})})
    return {"blocos": blocos, "exibicoes": exibicoes} if blocos or exibicoes else None


def _exibicao_para_preparar(bloco, usuario):
    """{"dados_url", "campo_id"?, "pre_carregar"?, "detalhe"?} da exibição do bloco, ou None se não vai para o aparelho."""
    config = _config_publica(bloco)
    embutida = config.get("exibicao")
    if not embutida or not _exibicao_baixavel(embutida["slug"], usuario):
        return None
    item = {"dados_url": embutida["dados_url"]}
    editar = config.get("editar")
    if editar:
        if editar.get("pre_carregar"):
            item["pre_carregar"] = editar["pre_carregar"]
        detalhe = _detalhe_para_preparar(bloco, usuario)
        if detalhe:
            item["detalhe"] = detalhe
        if len(item) > 1:
            item["campo_id"] = editar["campo_id"]
    return item


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def api_preparar(request):
    """
    GET /api/paginas/preparar/

    O que o aparelho baixa, depois do login, para usar sem internet, das
    páginas offline que o usuário pode abrir:
      - opcoes: endpoints de opções dos formulários (a casca guarda a
        primeira página de cada um);
      - exibicoes: a cópia ?tudo=1 de cada exibição (a casca filtra, busca e
        pagina sobre ela), com os formulários de edição (`pre_carregar`) e
        os dados da página de detalhe (`detalhe`) que o link da linha abre,
        baixados para as primeiras linhas;
      - blocos: blocos de dados (tabela, KPI, gráfico, lista) com os
        parâmetros da primeira abertura.
    Nunca cacheado.
    """
    endpoints = set()
    exibicoes = {}
    blocos = []
    for pagina in _paginas_offline():
        if not pode_ver_pagina(request.user, pagina):
            continue
        for bloco in _blocos_visiveis(pagina):
            if bloco.tipo == "formulario":
                try:
                    formulario = formulario_do_bloco(bloco.configuracao, pagina.publica)
                except FormularioDoBlocoIndisponivel:
                    continue
                endpoints |= _endpoints_de_opcoes(formulario["schema"])
            elif bloco.tipo == "exibicao" and apps.is_installed("exibicao_pci"):
                item = _exibicao_para_preparar(bloco, request.user)
                if item and item["dados_url"] not in exibicoes:
                    exibicoes[item["dados_url"]] = item
            elif bloco.tipo in _PARAMS_INICIAIS_DO_BLOCO and bloco.is_dinamico:
                blocos.append({"id": bloco.pk, "params": _PARAMS_INICIAIS_DO_BLOCO[bloco.tipo]})
    response = Response({"opcoes": sorted(endpoints), "exibicoes": list(exibicoes.values()), "blocos": blocos})
    response["Cache-Control"] = "no-store"
    return response
