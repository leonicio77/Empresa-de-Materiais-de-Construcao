"""
exibicao_pci.schema
====================
Monta as colunas efetivas de uma Exibicao (introspecção do auto_model +
overrides de ExibicaoColuna) e o que vai embutido na página. É assim que
o schema chega ao navegador: o bloco "exibicao" do paginas_pci o embute
no JSON da página (não há API pública de schema). A consulta (consulta.py)
usa as mesmas colunas efetivas para decidir o que pode ser buscado,
filtrado, ordenado e totalizado.
"""

import logging

from django.urls import reverse

from exibicao_pci import auto_schema
from exibicao_pci.models import Exibicao, ExibicaoColuna

logger = logging.getLogger(__name__)

# Chaves de cada coluna que vão para o navegador (o Field Django fica no servidor).
# `filtro` segue o campo do banco, nunca o formato: um decimal exibido como moeda
# continua filtrando por intervalo numérico.
_CHAVES_PUBLICAS = ("name", "label", "tipo", "ordenavel", "buscavel", "filtravel", "filtro", "totalizar", "config", "opcoes")


class ExibicaoIndisponivel(Exception):
    """Exibição inexistente, inativa ou com auto_model inválido. A mensagem é segura para o navegador."""


class ErroColuna(Exception):
    """Override inconsistente com o campo (ex.: busca num número). `atributo` = campo do ExibicaoColuna."""

    def __init__(self, campo: str, atributo: str, mensagem: str):
        super().__init__(f"Coluna '{campo}': {mensagem}")
        self.campo = campo
        self.atributo = atributo
        self.mensagem = mensagem


def _overrides(exibicao: Exibicao, substituir) -> dict:
    """Overrides por nome; `substituir` (clean() do Admin) entra no lugar da versão salva."""
    existentes = exibicao.colunas.all() if exibicao.pk else []
    overrides = {
        o.nome: o for o in existentes
        if substituir is None or substituir.pk is None or o.pk != substituir.pk
    }
    if substituir is not None:
        overrides[substituir.nome] = substituir
    return overrides


def _aplicar_override(coluna: dict, override: ExibicaoColuna) -> dict:
    field = coluna["_field"]
    nome = coluna["name"]
    mesclada = dict(coluna)
    if auto_schema.eh_calculada(coluna):
        if override.filtravel:
            raise ErroColuna(nome, "filtravel", "coluna calculada não tem busca nem filtro nesta versão.")
        if override.buscavel:
            raise ErroColuna(nome, "buscavel", "coluna calculada não tem busca nem filtro nesta versão.")
    if override.tipo:
        mesclada["tipo"] = override.tipo
    if override.label:
        mesclada["label"] = override.label
    if override.ordenavel is not None:
        mesclada["ordenavel"] = override.ordenavel
    if override.buscavel is not None:
        if override.buscavel and not auto_schema.eh_texto(field):
            raise ErroColuna(nome, "buscavel", "só campos de texto podem ser buscáveis.")
        mesclada["buscavel"] = override.buscavel
    if override.filtravel:
        if auto_schema.filtro_para_field(field) is None:
            raise ErroColuna(nome, "filtravel", "este tipo de campo não tem filtro (relações não são filtráveis).")
        mesclada["filtravel"] = True
    if override.totalizar:
        if override.totalizar not in auto_schema.totalizacoes_para_field(field):
            raise ErroColuna(nome, "totalizar", f"'{override.totalizar}' não se aplica a este tipo de campo.")
        mesclada["totalizar"] = override.totalizar
    if override.config:
        mesclada["config"] = {**coluna["config"], **override.config}
    return mesclada


def colunas_efetivas(exibicao: Exibicao, substituir: ExibicaoColuna | None = None) -> list[dict]:
    """
    Colunas da exibição na ordem final, com os overrides aplicados. Cada
    coluna traz `_field` (Field Django, interno); as calculadas vêm depois
    das base e trazem `_expressao` (interna, para o annotate). Lança ValueError /
    PermissionError (auto_model ou campos_auto inválidos) e ErroColuna
    (override inconsistente). Override de uma coluna inexistente = ErroColuna.
    """
    Model = auto_schema.resolver_model(exibicao.auto_model)
    base = auto_schema.gerar_colunas_automaticas(Model, exibicao.campos_auto or None)
    base += auto_schema.gerar_colunas_calculadas(Model, exibicao.colunas_calculadas, [c["name"] for c in base])
    overrides = _overrides(exibicao, substituir)

    nomes = {c["name"] for c in base}
    for nome in overrides:
        if nome not in nomes:
            raise ErroColuna(nome, "nome", "não é uma coluna da exibição (confira o auto_model e as colunas auto).")

    resultado = []
    for indice, coluna in enumerate(base):
        override = overrides.get(coluna["name"])
        if override is None:
            resultado.append({**coluna, "_ordem": (0, indice)})
            continue
        if not override.visivel:
            continue
        resultado.append({**_aplicar_override(coluna, override), "_ordem": (1 if override.ordem else 0, override.ordem or indice)})

    resultado.sort(key=lambda c: c["_ordem"])
    for coluna in resultado:
        del coluna["_ordem"]
        coluna["filtro"] = auto_schema.filtro_para_field(coluna["_field"]) if coluna["filtravel"] else None
    return resultado


def campo_id(exibicao: Exibicao) -> str:
    """Nome da pk do auto_model: vai em toda linha (link de edição, chave das linhas)."""
    return auto_schema.resolver_model(exibicao.auto_model)._meta.pk.name


def validar_ordenacao(exibicao: Exibicao, colunas: list[dict]) -> str:
    """Ordenação padrão efetiva ('-campo'); ErroColuna se apontar para uma coluna não ordenável."""
    bruto = (exibicao.ordenar_por or "").strip()
    if not bruto:
        return ""
    nome = bruto.removeprefix("-")
    if nome == campo_id(exibicao) or any(c["name"] == nome and c["ordenavel"] for c in colunas):
        return bruto
    raise ErroColuna(nome, "ordenar_por", f"a ordenação padrão '{bruto}' precisa ser uma coluna ordenável ou a pk.")


def publica(coluna: dict) -> dict:
    """A coluna no contrato do front-end (sem o Field Django)."""
    return {chave: coluna[chave] for chave in _CHAVES_PUBLICAS}


def schema_da_exibicao(exibicao: Exibicao) -> dict:
    """ExibicaoSchema no contrato do front-end (exibicao_pci/frontend/src/types/schema.ts)."""
    colunas = colunas_efetivas(exibicao)
    busca = exibicao.busca and any(c["buscavel"] for c in colunas)
    return {
        "colunas": [publica(c) for c in colunas],
        "busca": busca,
        "busca_qrcode": busca and exibicao.busca_qrcode,
        "paginacao": exibicao.paginacao,
        "ordenacao_padrao": validar_ordenacao(exibicao, colunas),
        "campo_id": campo_id(exibicao),
        "exportar": exibicao.permite_exportar,
    }


def exibicao_para_embutir(slug: str, exigir_publico: bool = False) -> dict:
    """
    Tudo o que um front-end precisa para renderizar a exibição sem
    requisição extra: {"slug", "nome", "schema", "dados_url", "exportar_url"}.

    `exigir_publico`: quem embute num contexto sem login (ex.: página
    pública) recusa exibições cujos dados exigiriam autenticação.

    Lança ExibicaoIndisponivel com mensagem genérica; o detalhe (whitelist,
    model inexistente…) vai só para o log. auto_model e filtros nunca vão
    para o navegador.
    """
    try:
        exibicao = Exibicao.objects.get(slug=slug, ativo=True)
    except Exibicao.DoesNotExist:
        raise ExibicaoIndisponivel(f"Exibição '{slug}' não encontrada.")

    if exigir_publico and not exibicao.publica:
        raise ExibicaoIndisponivel(
            f"A exibição '{slug}' não é pública: os dados exigiriam login numa página pública."
        )

    try:
        schema = schema_da_exibicao(exibicao)
    except (PermissionError, ValueError, ErroColuna) as e:
        logger.warning("exibicao_pci: não foi possível montar o schema da exibição '%s': %s", slug, e)
        raise ExibicaoIndisponivel(f"Exibição '{slug}' indisponível.")

    embutida = {
        "slug": exibicao.slug,
        "nome": exibicao.nome,
        "schema": schema,
        "dados_url": reverse("exibicao-dados", kwargs={"slug": exibicao.slug}),
    }
    if exibicao.permite_exportar:
        embutida["exportar_url"] = reverse("exibicao-exportar", kwargs={"slug": exibicao.slug})
    return embutida


def prefixo_api() -> str:
    """Prefixo comum das URLs de dados e exportação (o SW do paginas_pci as manda sempre para a rede)."""
    return reverse("exibicao-dados", kwargs={"slug": "x"}).split("x/dados/")[0]
