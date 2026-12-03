"""
formulario_pci.schema
======================
Monta o FormSchema efetivo de um Formulario (introspecção do auto_model +
overrides de FormularioCampo, blocos inline e etapas, regras de
condição e cálculo). É assim que o schema chega ao navegador:
o bloco "formulario" do paginas_pci o embute no JSON da página (não há
API pública de schema), e a página renderiza offline a partir do cache
do SW. O submit (views.py) usa campos_efetivos para validar o payload.
"""

import logging

from django.db import models
from django.urls import reverse

from formulario_pci import auto_schema, formula, regras
from formulario_pci.models import Formulario, FormularioCampo, FormularioInlineCampo

logger = logging.getLogger(__name__)


class FormularioIndisponivel(Exception):
    """Formulário inexistente, inativo ou com auto_model inválido. A mensagem é segura para o navegador."""


def _overrides(existentes, substituir) -> dict:
    """Overrides por nome; `substituir` (clean() do Admin) entra no lugar da versão salva."""
    overrides = {
        o.nome: o for o in existentes
        if substituir is None or substituir.pk is None or o.pk != substituir.pk
    }
    if substituir is not None:
        overrides[substituir.nome] = substituir
    return overrides


def _mesclar(Model, campos_base: list[dict], overrides: dict) -> list[dict]:
    """Aplica os overrides (FormularioCampo / FormularioInlineCampo) à introspecção e ordena."""
    resultado = []
    for indice, campo in enumerate(campos_base):
        override = overrides.get(campo["name"])
        if override is None:
            resultado.append({**campo, "_ordem": (0, indice)})
            continue
        if not override.visivel:
            continue
        mesclado = dict(campo)
        if override.tipo:
            mesclado["type"] = override.tipo
        if override.label:
            mesclado["label"] = override.label
        if override.obrigatorio is not None:
            mesclado["required"] = override.obrigatorio
        config = getattr(override, "config", None)
        if config:
            config = dict(config)
            opcoes = config.pop("opcoes", None)
            if isinstance(override, FormularioInlineCampo):
                opcoes = None  # opções fixas só no mestre (a validação das linhas não as conhece)
            mesclado["config"] = {**(campo.get("config") or {}), **config}
            if opcoes is not None:
                mesclado["type"] = "picker"
                mesclado["options"] = opcoes_configuradas(Model._meta.get_field(campo["name"]), opcoes)
                mesclado["opcoesFixas"] = True
        if override.somente_leitura:
            mesclado["readonly"] = True
            mesclado["somenteLeitura"] = True
            mesclado["required"] = False
        condicao = regras.normalizar_mostrar_se(campo["name"], override.mostrar_se)
        if condicao:
            mesclado["mostrarSe"] = condicao
        if override.formula.strip():
            try:
                mesclado["formula"] = formula.parse(override.formula)
            except formula.ErroFormula as e:
                raise regras.ErroRegra(campo["name"], "formula", str(e))
            mesclado["readonly"] = True
            mesclado["required"] = False
            casas = regras.casas(Model._meta.get_field(campo["name"]))
            if casas is not None:
                mesclado["config"] = {**mesclado["config"], "casas": casas}
        resultado.append({**mesclado, "_ordem": (1 if override.ordem else 0, override.ordem or indice)})

    resultado.sort(key=lambda c: c["_ordem"])
    for campo in resultado:
        del campo["_ordem"]
    return resultado


def opcoes_configuradas(field, opcoes) -> list[dict]:
    """
    `config.opcoes` de um campo, validado: subconjunto dos choices do model
    (o label substitui o do model) ou as opções de um CharField/TextField
    sem choices. regras.ErroRegra(atributo="config") se inválido.
    """
    def erro(mensagem):
        return regras.ErroRegra(field.name, "config", mensagem)

    texto = isinstance(field, (models.CharField, models.TextField))
    if field.is_relation or not (field.choices or texto):
        raise erro("'opcoes' só vale em campo com choices ou campo de texto.")
    if not isinstance(opcoes, list) or not opcoes:
        raise erro("'opcoes' precisa ser uma lista não vazia de {\"value\", \"label\"}.")
    do_model = {str(valor): str(rotulo) for valor, rotulo in field.flatchoices} if field.choices else None
    resultado, vistos = [], set()
    for opcao in opcoes:
        if not isinstance(opcao, dict) or not isinstance(opcao.get("value"), (str, int)) or opcao["value"] == "":
            raise erro("Cada opção precisa de um 'value' (texto ou número).")
        valor = str(opcao["value"])
        if valor in vistos:
            raise erro(f"Opção '{valor}' repetida.")
        vistos.add(valor)
        if do_model is not None and valor not in do_model:
            raise erro(f"'{valor}' não está nos choices do campo.")
        rotulo = opcao.get("label")
        if rotulo is not None and not isinstance(rotulo, str):
            raise erro("'label' precisa ser texto.")
        padrao = do_model[valor] if do_model is not None else valor
        resultado.append({"value": opcao["value"], "label": (rotulo or "").strip() or padrao})
    return resultado


def campos_efetivos(formulario: Formulario, substituir=None) -> list[dict]:
    """
    Funde a introspecção automática do auto_model com os overrides de
    FormularioCampo, e ordena o resultado. `substituir`: override ainda
    não salvo (validação no Admin).
    """
    Model = auto_schema.resolver_model(formulario.auto_model)
    campos_base = auto_schema.gerar_schema_automatico(Model, campos=formulario.campos_auto or None)
    existentes = formulario.campos.all() if formulario.pk else []
    sub = substituir if isinstance(substituir, FormularioCampo) else None
    campos = _mesclar(Model, campos_base, _overrides(existentes, sub))
    return _com_atributos([_com_endpoint(formulario, campo, campo["name"]) for campo in campos])


def relacao_do_inline(auto_model: str, relacao: str):
    """
    ManyToOneRel de `relacao` (acessor reverso) no auto_model. Lança
    ValueError se não for um FK reverso, PermissionError se o model filho
    estiver fora da whitelist.
    """
    Model = auto_schema.resolver_model(auto_model)
    for rel in Model._meta.related_objects:
        if rel.get_accessor_name() != relacao:
            continue
        if not rel.one_to_many:
            raise ValueError(f"'{relacao}' não é uma relação de FK (um-para-muitos) de {auto_model}.")
        auto_schema.resolver_model(rel.related_model._meta.label)
        return rel
    raise ValueError(f"'{relacao}' não é uma relação reversa de {auto_model}.")


def _com_endpoint(formulario: Formulario, campo: dict, nome_qualificado: str) -> dict:
    if not campo.get("fk"):
        return campo
    endpoint = reverse("formulario-opcoes", kwargs={"slug": formulario.slug, "campo": nome_qualificado})
    return {**campo, "fk": {**campo["fk"], "endpoint": endpoint}}


def _com_atributos(campos: list[dict]) -> list[dict]:
    """
    Campo FK que controla alguma condição com `via` leva em fk.atributos os
    caminhos usados: o endpoint de opções devolve esses atributos em cada opção.
    """
    vias: dict[str, set] = {}
    for campo in campos:
        condicao = campo.get("mostrarSe")
        if condicao and condicao.get("via"):
            vias.setdefault(condicao["campo"], set()).add(condicao["via"])
    return [
        {**campo, "fk": {**campo["fk"], "atributos": sorted(vias[campo["name"]])}}
        if campo.get("fk") and campo["name"] in vias else campo
        for campo in campos
    ]


def inlines_efetivos(formulario: Formulario, substituir=None) -> list[dict]:
    """
    Inlines do formulário prontos para validar e gravar:
    {"config": FormularioInline, "name", "model", "fk_pai", "fields", "nomes"}.
    Os campos das linhas não têm a FK para o pai; FKs das linhas usam o
    nome qualificado "<relacao>.<campo>" no endpoint de opções. Os campos
    passam pelos overrides de FormularioInlineCampo (`substituir`: um
    ainda não salvo, validação no Admin).
    """
    resultado = []
    for inline in formulario.inlines.all():
        rel = relacao_do_inline(formulario.auto_model, inline.relacao)
        Filho = rel.related_model
        fk_pai = rel.field.name
        campos_base = [
            c for c in auto_schema.gerar_schema_automatico(Filho, campos=inline.campos_auto or None)
            if c["name"] != fk_pai
        ]
        sub = substituir if isinstance(substituir, FormularioInlineCampo) and substituir.inline_id == inline.pk else None
        campos = _com_atributos([
            _com_endpoint(formulario, campo, f"{inline.relacao}.{campo['name']}")
            for campo in _mesclar(Filho, campos_base, _overrides(inline.campos.all(), sub))
        ])
        resultado.append({
            "config": inline,
            "name": inline.relacao,
            "model": Filho,
            "fk_pai": fk_pai,
            "fields": campos,
            "nomes": [c["name"] for c in campos],
        })
    return resultado


def campos_e_inlines(formulario: Formulario, substituir=None) -> tuple[list[dict], list[dict]]:
    """campos_efetivos + inlines_efetivos com as regras validadas (regras.ErroRegra se inválidas)."""
    campos = campos_efetivos(formulario, substituir)
    inlines = inlines_efetivos(formulario, substituir)
    Model = auto_schema.resolver_model(formulario.auto_model)
    regras.validar_escopo(campos, Model, {i["name"]: i["fields"] for i in inlines})
    for inline in inlines:
        regras.validar_escopo(inline["fields"], inline["model"])
    return campos, inlines


def _etapas(formulario: Formulario, campos: list[dict], inlines: list[dict]) -> list[dict]:
    """Campos e inlines agrupados por etapa; sem etapa = primeira. Etapa vazia some."""
    etapas = list(formulario.etapas.all())
    if not etapas:
        return []
    por_id = {e.pk: {"titulo": e.titulo, "campos": [], "nested": []} for e in etapas}
    primeira = por_id[etapas[0].pk]
    etapa_do_campo = {c.nome: c.etapa_id for c in formulario.campos.all()}
    for campo in campos:
        por_id.get(etapa_do_campo.get(campo["name"]), primeira)["campos"].append(campo["name"])
    for inline in inlines:
        por_id.get(inline["config"].etapa_id, primeira)["nested"].append(inline["name"])
    return [por_id[e.pk] for e in etapas if por_id[e.pk]["campos"] or por_id[e.pk]["nested"]]


def schema_do_formulario(formulario: Formulario) -> dict:
    """FormSchema no contrato do front-end: {"fields", "nested", "etapas"}."""
    campos, inlines = campos_e_inlines(formulario)
    return {
        "fields": campos,
        "nested": [
            {
                "name": i["name"],
                "label": i["config"].label,
                "fields": i["fields"],
                "min": i["config"].min_linhas,
                "max": i["config"].max_linhas,
                "fixas": i["config"].linhas_fixas,
            }
            for i in inlines
        ],
        "etapas": _etapas(formulario, campos, inlines),
    }


def formulario_para_embutir(slug: str, exigir_publico: bool = False) -> dict:
    """
    Tudo o que um front-end precisa para renderizar e enviar o formulário
    sem requisição extra: {"slug", "nome", "schema", "submit_url"}.

    `exigir_publico`: quem embute num contexto sem login (ex.: página
    pública) recusa formulários cujo envio exigiria autenticação.

    Lança FormularioIndisponivel com mensagem genérica; o detalhe (whitelist,
    model inexistente…) vai só para o log.
    """
    try:
        formulario = Formulario.objects.get(slug=slug, ativo=True)
    except Formulario.DoesNotExist:
        raise FormularioIndisponivel(f"Formulário '{slug}' não encontrado.")

    if exigir_publico and not formulario.publica:
        raise FormularioIndisponivel(
            f"O formulário '{slug}' não é público: o envio exigiria login numa página pública."
        )

    try:
        schema = schema_do_formulario(formulario)
    except (PermissionError, ValueError) as e:
        logger.warning("formulario_pci: não foi possível montar o schema do formulário '%s': %s", slug, e)
        raise FormularioIndisponivel(f"Formulário '{slug}' indisponível.")

    return {
        "slug": formulario.slug,
        "nome": formulario.nome,
        "schema": schema,
        "submit_url": reverse("formulario-submit", kwargs={"slug": formulario.slug}),
        "permite_edicao": formulario.permite_edicao,
        "permite_criacao": formulario.permite_criacao,
        # O front troca "__id__" pelo id do registro (?id= da página).
        "registro_url": reverse("formulario-registro", kwargs={"slug": formulario.slug, "pk": "__id__"}),
    }
