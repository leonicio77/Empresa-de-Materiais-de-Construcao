"""
formulario_pci.auto_schema
============================
Gera o FormSchema (lista de campos) por introspecção automática de um
model Django, sem necessidade de cadastrar cada campo manualmente.

Segurança: só introspecta models que estejam na whitelist
(settings.FORMULARIO_PCI_MODELS_PERMITIDOS ou @allow_auto_form).

Cobre os tipos que o front-end (@pci/formulario-dinamico) já sabe
renderizar. Relações viram `picker` (FK, OneToOne) ou `multi` (M2M), com as
opções servidas por GET /api/formularios/<slug>/opcoes/<campo>/; campos
com `choices` viram `picker` com as opções fixas no schema. Campos Django
sem tipo equivalente no catálogo (DateTimeField, FileField, JSONField etc.)
são pulados silenciosamente — mesmo espírito de DynamicForm já ignorar
tipos de campo desconhecidos no front-end.

`telefone`, `cpf`, `cnpj` e `peso` não têm inferência automática (não
existe campo Django equivalente) — só chegam ao schema via override
explícito de FormularioCampo.tipo no Admin.
"""

import logging
from decimal import Decimal
from typing import Callable

from django.apps import apps
from django.conf import settings
from django.db import models

logger = logging.getLogger(__name__)


def is_model_permitido(app_label: str, model_name: str) -> bool:
    """
    Verifica se o model está na whitelist (settings OU decorator).
    Retorna True se o model pode ser introspectado automaticamente.
    """
    full_name = f"{app_label}.{model_name}"

    permitidos = getattr(settings, "FORMULARIO_PCI_MODELS_PERMITIDOS", [])
    if full_name in permitidos:
        return True

    try:
        Model = apps.get_model(app_label, model_name)
        return getattr(Model, "_formulario_pci_permitido", False)
    except LookupError:
        return False


def allow_auto_form(model_class):
    """
    Decorador de classe para permitir que um model seja introspectado
    automaticamente pelo auto_schema (sem entrar em
    FORMULARIO_PCI_MODELS_PERMITIDOS).

    Exemplo:
        @allow_auto_form
        class Produto(models.Model):
            nome = CharField(...)
            preco = DecimalField(...)
    """
    model_class._formulario_pci_permitido = True
    logger.debug(
        "formulario_pci.auto_schema: model '%s.%s' permitido para auto-form.",
        model_class._meta.app_label, model_class.__name__,
    )
    return model_class


def resolver_model(auto_model: str):
    """Resolve 'app_label.ModelName' para a classe do model Django, checando a whitelist."""
    if not auto_model or "." not in auto_model:
        raise ValueError(
            f"auto_model inválido: '{auto_model}'. "
            "Use o formato 'app_label.ModelName'. Ex: 'estoque.Produto'."
        )
    app_label, model_name = auto_model.rsplit(".", 1)

    if not is_model_permitido(app_label, model_name):
        raise PermissionError(
            f"Model '{auto_model}' não está na whitelist. "
            "Adicione em FORMULARIO_PCI_MODELS_PERMITIDOS ou use @allow_auto_form."
        )

    try:
        return apps.get_model(app_label, model_name)
    except LookupError:
        raise ValueError(f"Model '{auto_model}' não encontrado no Django.")


# ──────────────────────────────────────────────
# RESOLVEDORES POR TIPO
# ──────────────────────────────────────────────
# Mesma separação do fieldRegistry do front-end (um resolvedor por tipo de
# campo, ao invés de uma função monolítica de if/elif) — só que aqui, em
# vez de um dict simples { tipo: Componente }, é uma lista ORDENADA de
# (tipo, predicado), porque a hierarquia de classes do Django exige checar
# os tipos mais específicos primeiro (EmailField é subclasse de CharField,
# DateTimeField é subclasse de DateField).
#
# `telefone`, `cpf`, `cnpj` e `peso` não entram aqui — não existe field
# Django que sinalize "isto é um CPF" ou "isto é um telefone" por
# introspecção; esses tipos só chegam ao schema via override explícito de
# FormularioCampo.tipo no Admin.

def _eh_arquivo(field) -> bool:
    return isinstance(field, models.FileField)


def _eh_email(field) -> bool:
    return isinstance(field, models.EmailField)


def _eh_textarea(field) -> bool:
    return isinstance(field, models.TextField)


def _eh_checkbox(field) -> bool:
    return isinstance(field, models.BooleanField)


def _eh_data(field) -> bool:
    # DateTimeField é subclasse de DateField mas não tem tipo equivalente
    # no catálogo Fase 1 — exclui explicitamente.
    return isinstance(field, models.DateField) and not isinstance(field, models.DateTimeField)


def _eh_decimal(field) -> bool:
    return isinstance(field, (models.DecimalField, models.FloatField))


def _eh_number(field) -> bool:
    return isinstance(field, models.IntegerField)


def _eh_text(field) -> bool:
    return isinstance(field, models.CharField)


# Registry: lista ordenada (tipo, resolvedor) — primeiro que casar, vence.
FIELD_TYPE_RESOLVERS: list[tuple[str, Callable[[models.Field], bool]]] = [
    ("arquivo", _eh_arquivo),
    ("email", _eh_email),
    ("textarea", _eh_textarea),
    ("checkbox", _eh_checkbox),
    ("data", _eh_data),
    ("preco", _eh_decimal),
    ("number", _eh_number),
    ("text", _eh_text),
]


def _eh_declarado(field) -> bool:
    """
    Campo declarado no próprio model. Desde o Django 6.1 o M2M não é mais
    `concrete` (não tem coluna), então entra à parte; relações reversas
    são `auto_created` e ficam de fora.
    """
    if field.auto_created:
        return False
    return getattr(field, "concrete", False) or bool(getattr(field, "many_to_many", False))


def eh_relacao_editavel(field) -> bool:
    """
    FK, OneToOne ou M2M declarados no model (não relações reversas nem
    GenericForeignKey) e editáveis. M2M com `through` próprio fica de fora:
    o ModelSerializer não grava esse tipo de relação.
    """
    if not (field.is_relation and _eh_declarado(field)):
        return False
    if not getattr(field, "editable", True):
        return False
    return not (field.many_to_many and not field.remote_field.through._meta.auto_created)


def _tipo_para_field(field) -> str | None:
    """
    Resolve o tipo do catálogo para um Django model field. Relações e
    `choices` primeiro; depois FIELD_TYPE_RESOLVERS em ordem. Retorna None
    se nada casar (campo deve ser pulado).
    """
    if field.is_relation:
        return "multi" if field.many_to_many else "picker"
    if field.choices:
        return "picker"
    for tipo, resolvedor in FIELD_TYPE_RESOLVERS:
        if resolvedor(field):
            return tipo
    return None


def _campos_elegiveis(model, campos: list[str] | None):
    """
    Itera model._meta.get_fields(), filtra campos concretos e editáveis
    (inclui FK/O2O/M2M do próprio model; exclui relações reversas, pk e
    campos não editáveis), respeita a lista
    `campos` quando fornecida (senão usa todos os elegíveis, na ordem de
    declaração do model).
    """
    todos = [
        f for f in model._meta.get_fields()
        if _eh_declarado(f)
        and (not f.is_relation or eh_relacao_editavel(f))
        and getattr(f, "editable", True)
        and not f.primary_key
    ]
    if campos:
        por_nome = {f.name: f for f in todos}
        return [por_nome[nome] for nome in campos if nome in por_nome]
    return todos


def gerar_schema_automatico(model, campos: list[str] | None = None) -> list[dict]:
    """
    Gera a lista base de campos do FormSchema por introspecção do model.

    Retorna dicts no formato base do contrato FieldSchema do front-end:
        {"name": ..., "type": ..., "label": ..., "required": ...,
         "options": None, "fk": None, "config": {}}

    Campos sem mapeamento em _tipo_para_field são pulados (log debug).
    """
    resultado = []
    for field in _campos_elegiveis(model, campos):
        tipo = _tipo_para_field(field)
        if tipo is None:
            logger.debug(
                "formulario_pci.auto_schema: campo '%s.%s' (%s) sem tipo equivalente — pulado.",
                model.__name__, field.name, field.__class__.__name__,
            )
            continue
        resultado.append({
            "name": field.name,
            "type": tipo,
            "label": str(field.verbose_name),
            "required": not field.blank,
            "options": _opcoes_fixas(field),
            # O endpoint depende do slug do formulário: schema.campos_efetivos preenche.
            "fk": {"endpoint": None, "labelField": "label"} if field.is_relation else None,
            "config": _config_base(field),
        })
    return resultado


def _config_base(field) -> dict:
    """
    `passo` (atributo step do input "number") para campos não inteiros: sem
    ele, o navegador recusa 1,5 quando o tipo é trocado para "number". O
    DecimalField usa as casas do model; o FloatField aceita qualquer valor.
    """
    if isinstance(field, models.DecimalField):
        return {"passo": format(Decimal(1).scaleb(-field.decimal_places), "f")}
    if isinstance(field, models.FloatField):
        return {"passo": "any"}
    return {}


def _opcoes_fixas(field) -> list[dict] | None:
    """`choices` do campo no formato FieldOption do front-end (sem a opção vazia)."""
    if field.is_relation or not field.choices:
        return None
    return [
        {"value": valor, "label": str(rotulo)}
        for valor, rotulo in field.flatchoices
        if valor not in ("", None)
    ]
