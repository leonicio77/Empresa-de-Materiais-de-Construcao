"""
exibicao_pci.auto_schema
=========================
Gera as colunas de uma exibição por introspecção de um model Django.

Segurança: só introspecta models que estejam na whitelist
(settings.EXIBICAO_PCI_MODELS_PERMITIDOS ou @allow_auto_exibicao). Uma
coluna pode atravessar FKs (`fornecedor__nome`): cada model atravessado
também precisa estar na whitelist. Uma coluna que É a FK (`fornecedor`)
mostra só o `__str__` do registro, sem exigir o model relacionado.

Diferente do formulario_pci (que só lista campos editáveis), aqui tudo é
só leitura: DateTimeField, campos não editáveis e a pk entram. M2M e
relações reversas ficam de fora (uma célula tem um valor só).
"""

import logging
import operator
import re
from decimal import Decimal
from typing import Callable

from django.apps import apps
from django.conf import settings
from django.core.exceptions import FieldDoesNotExist
from django.db import models
from django.db.models import ExpressionWrapper, F, Func
from django.db.models.functions import NullIf, Round

logger = logging.getLogger(__name__)

SEPARADOR = "__"

# Nunca entram na lista automática (podem ser incluídos só por nome em campos_auto).
_OCULTOS_POR_PADRAO = {"password"}


def is_model_permitido(app_label: str, model_name: str) -> bool:
    """True se o model está em EXIBICAO_PCI_MODELS_PERMITIDOS ou tem @allow_auto_exibicao."""
    full_name = f"{app_label}.{model_name}"
    if full_name in getattr(settings, "EXIBICAO_PCI_MODELS_PERMITIDOS", []):
        return True
    try:
        Model = apps.get_model(app_label, model_name)
        return getattr(Model, "_exibicao_pci_permitido", False)
    except LookupError:
        return False


def allow_auto_exibicao(model_class):
    """
    Decorador de classe para permitir que um model seja exibido
    automaticamente (sem entrar em EXIBICAO_PCI_MODELS_PERMITIDOS).

    Exemplo:
        @allow_auto_exibicao
        class Produto(models.Model):
            ...
    """
    model_class._exibicao_pci_permitido = True
    return model_class


def _checar_whitelist(Model) -> None:
    if not is_model_permitido(Model._meta.app_label, Model.__name__):
        raise PermissionError(
            f"Model '{Model._meta.label}' não está na whitelist. "
            "Adicione em EXIBICAO_PCI_MODELS_PERMITIDOS ou use @allow_auto_exibicao."
        )


def resolver_model(auto_model: str):
    """Resolve 'app_label.ModelName' para a classe do model, checando a whitelist."""
    if not auto_model or "." not in auto_model:
        raise ValueError(
            f"auto_model inválido: '{auto_model}'. "
            "Use o formato 'app_label.ModelName'. Ex: 'estoque.Produto'."
        )
    app_label, model_name = auto_model.rsplit(".", 1)
    try:
        Model = apps.get_model(app_label, model_name)
    except LookupError:
        raise ValueError(f"Model '{auto_model}' não encontrado no Django.")
    _checar_whitelist(Model)
    return Model


def _eh_fk_direta(field) -> bool:
    """FK ou OneToOne declarados no model (não reversos, não M2M)."""
    return bool(field.is_relation and getattr(field, "concrete", False) and (field.many_to_one or field.one_to_one))


def resolver_caminho(Model, caminho: str):
    """
    Field Django final de `caminho` ("nome" ou "fornecedor__nome").
    Cada passo intermediário precisa ser uma FK/OneToOne direta para um
    model na whitelist. Lança ValueError (caminho inválido) ou
    PermissionError (model fora da whitelist).
    """
    partes = caminho.split(SEPARADOR)
    atual = Model
    for indice, parte in enumerate(partes):
        try:
            field = atual._meta.get_field(parte)
        except FieldDoesNotExist:
            raise ValueError(f"'{caminho}': '{parte}' não é um campo de {atual._meta.label}.")
        if not getattr(field, "concrete", False) or field.many_to_many:
            raise ValueError(f"'{caminho}': '{parte}' não pode ser exibido (relação reversa ou M2M).")
        if indice < len(partes) - 1:
            if not _eh_fk_direta(field):
                raise ValueError(f"'{caminho}': '{parte}' não é uma FK para atravessar.")
            atual = field.related_model
            _checar_whitelist(atual)
    return field


# ──────────────────────────────────────────────
# Tipos (formatador no front-end)
# ──────────────────────────────────────────────
# Lista ORDENADA (tipo, predicado), como em formulario_pci/auto_schema.py:
# subclasses primeiro (EmailField é CharField, DateTimeField é DateField).

FIELD_TYPE_RESOLVERS: list[tuple[str, Callable[[models.Field], bool]]] = [
    ("email", lambda f: isinstance(f, models.EmailField)),
    ("booleano", lambda f: isinstance(f, models.BooleanField)),
    ("datahora", lambda f: isinstance(f, models.DateTimeField)),
    ("data", lambda f: isinstance(f, models.DateField)),
    ("decimal", lambda f: isinstance(f, (models.DecimalField, models.FloatField))),
    ("numero", lambda f: isinstance(f, models.IntegerField)),
    ("texto", lambda f: isinstance(f, (models.CharField, models.TextField, models.UUIDField))),
]


def tipo_para_field(field) -> str | None:
    """Tipo do formatador; None = campo sem formato conhecido (pulado)."""
    if field.is_relation:
        return "relacao"
    if field.choices:
        return "escolha"
    for tipo, resolvedor in FIELD_TYPE_RESOLVERS:
        if resolvedor(field):
            return tipo
    return None


# ──────────────────────────────────────────────
# Capacidades (o que a consulta aceita fazer com o campo)
# ──────────────────────────────────────────────

def eh_texto(field) -> bool:
    return isinstance(field, (models.CharField, models.TextField)) and not field.choices and not field.is_relation


def eh_numerico(field) -> bool:
    return (
        isinstance(field, (models.IntegerField, models.DecimalField, models.FloatField))
        and not field.choices and not field.is_relation
    )


def eh_data(field) -> bool:
    return isinstance(field, models.DateField)  # inclui DateTimeField


def filtro_para_field(field) -> str | None:
    """Tipo de filtro que o campo aceita: texto, numero, data, booleano, escolha; None = nenhum."""
    if field.is_relation:
        return None
    if field.choices:
        return "escolha"
    if isinstance(field, models.BooleanField):
        return "booleano"
    if eh_data(field):
        return "data"
    if eh_numerico(field):
        return "numero"
    if eh_texto(field):
        return "texto"
    return None


def totalizacoes_para_field(field) -> set[str]:
    """Agregações que fazem sentido no campo."""
    permitidas = {"contagem"}
    if eh_numerico(field):
        permitidas |= {"soma", "media", "min", "max"}
    elif eh_data(field):
        permitidas |= {"min", "max"}
    return permitidas


# ──────────────────────────────────────────────
# Colunas base
# ──────────────────────────────────────────────

def _rotulo(texto) -> str:
    texto = str(texto)
    return texto[:1].upper() + texto[1:]


def _opcoes_fixas(field) -> list[dict] | None:
    if field.is_relation or not field.choices:
        return None
    return [{"value": valor, "label": str(rotulo)} for valor, rotulo in field.flatchoices if valor not in ("", None)]


def coluna_base(Model, caminho: str) -> dict | None:
    """
    Coluna de `caminho` com os padrões inferidos, ou None se o campo não
    tiver formato conhecido. `_field` (o Field Django) é interno: não vai
    para o navegador.
    """
    field = resolver_caminho(Model, caminho)
    tipo = tipo_para_field(field)
    if tipo is None:
        logger.debug("exibicao_pci.auto_schema: '%s.%s' sem tipo equivalente — pulado.", Model.__name__, caminho)
        return None

    rotulos, atual = [], Model
    for parte in caminho.split(SEPARADOR):
        f = atual._meta.get_field(parte)
        rotulos.append(_rotulo(f.verbose_name))
        atual = f.related_model if f.is_relation else atual

    config = {}
    if isinstance(field, models.DecimalField):
        config["casas"] = field.decimal_places

    return {
        "name": caminho,
        "label": " › ".join(rotulos),
        "tipo": tipo,
        "ordenavel": not field.is_relation,
        "buscavel": eh_texto(field),
        "filtravel": False,
        "totalizar": "",
        "config": config,
        "opcoes": _opcoes_fixas(field),
        "_field": field,
    }


def campos_padrao(Model) -> list[str]:
    """Campos concretos do model (FKs incluídas, M2M e pk fora), na ordem de declaração."""
    return [
        f.name for f in Model._meta.concrete_fields
        if not f.primary_key and f.name not in _OCULTOS_POR_PADRAO
    ]


def gerar_colunas_automaticas(Model, campos: list[str] | None = None) -> list[dict]:
    """
    Colunas base do model: `campos` (caminhos, na ordem dada) ou todos os
    campos padrão. Caminho inválido em `campos` lança ValueError/PermissionError.
    """
    colunas = []
    for caminho in campos or campos_padrao(Model):
        coluna = coluna_base(Model, caminho)
        if coluna is not None:
            colunas.append(coluna)
    return colunas


# ──────────────────────────────────────────────
# Colunas calculadas (Exibicao.colunas_calculadas)
# ──────────────────────────────────────────────
# Operação entre dois campos numéricos, feita no banco (annotate): ordena,
# totaliza e sai no CSV como uma coluna comum. Sem busca e sem filtro.

OPERACOES_CALCULADAS = {
    "somar": operator.add,
    "subtrair": operator.sub,
    "multiplicar": operator.mul,
    "dividir": operator.truediv,
}
CASAS_PADRAO = 2
CASAS_MAX = 6
_NOME_CALCULADA = re.compile(r"^[a-z][a-z0-9_]*$")
# Precisão dos operandos e do resultado (os campos numéricos do Django cabem aqui).
_DIGITOS = 30
_CASAS_OPERANDO = 10


def _casas(definicao: dict) -> int:
    casas = definicao.get("casas", CASAS_PADRAO)
    return casas if isinstance(casas, int) and not isinstance(casas, bool) else -1


def validar_calculadas(Model, calculadas, nomes_ocupados) -> None:
    """
    Confere a lista de colunas calculadas. `nomes_ocupados`: nomes das
    colunas base (caminhos de campos_auto). Lança ValueError (definição
    inválida, com a posição) ou PermissionError (operando atravessa um
    model fora da whitelist).
    """
    if not isinstance(calculadas, list):
        raise ValueError("Use uma lista de colunas calculadas.")
    vistos = set(nomes_ocupados)
    for posicao, definicao in enumerate(calculadas, start=1):
        prefixo = f"Coluna calculada {posicao}"
        if not isinstance(definicao, dict):
            raise ValueError(f"{prefixo}: use um objeto JSON.")
        nome = definicao.get("nome")
        if not isinstance(nome, str) or not _NOME_CALCULADA.match(nome) or SEPARADOR in nome:
            raise ValueError(f"{prefixo}: 'nome' precisa ser minúsculo, começar com letra e usar só letras, números e '_' (sem '__').")
        prefixo = f"Coluna calculada '{nome}'"
        if nome in vistos:
            raise ValueError(f"{prefixo}: o nome já é usado por outra coluna.")
        try:
            Model._meta.get_field(nome)
            raise ValueError(f"{prefixo}: o nome é igual a um campo de {Model._meta.label}.")
        except FieldDoesNotExist:
            pass
        vistos.add(nome)
        if definicao.get("operacao") not in OPERACOES_CALCULADAS:
            raise ValueError(f"{prefixo}: 'operacao' precisa ser uma de: {', '.join(OPERACOES_CALCULADAS)}.")
        campos = definicao.get("campos")
        if not isinstance(campos, list) or len(campos) != 2 or not all(isinstance(c, str) for c in campos):
            raise ValueError(f"{prefixo}: 'campos' precisa ser uma lista com exatamente dois caminhos.")
        for caminho in campos:
            field = resolver_caminho(Model, caminho)
            if not eh_numerico(field):
                raise ValueError(f"{prefixo}: '{caminho}' não é um campo numérico.")
        if not 0 <= _casas(definicao) <= CASAS_MAX:
            raise ValueError(f"{prefixo}: 'casas' precisa ser um inteiro de 0 a {CASAS_MAX}.")
        if "label" in definicao and not isinstance(definicao["label"], str):
            raise ValueError(f"{prefixo}: 'label' precisa ser texto.")


class _ComoDecimal(Func):
    """
    Operando como número não inteiro: inteiro / inteiro seria divisão inteira
    no banco. No SQLite o Cast do Django para DecimalField vira NUMERIC, que
    continua inteiro; lá vai REAL (o resultado é arredondado às casas depois).
    """
    template = "CAST(%(expressions)s AS NUMERIC)"

    def as_sqlite(self, compiler, connection, **extra):
        return super().as_sql(compiler, connection, template="CAST(%(expressions)s AS REAL)", **extra)


def _decimal_operando():
    return models.DecimalField(max_digits=_DIGITOS, decimal_places=_CASAS_OPERANDO)


def _operando(caminho: str):
    return _ComoDecimal(F(caminho), output_field=_decimal_operando())


def coluna_calculada(definicao: dict) -> dict:
    """Coluna de uma definição já validada. `_expressao` (para o annotate) fica no servidor."""
    casas = _casas(definicao)
    a, b = (_operando(c) for c in definicao["campos"])
    if definicao["operacao"] == "dividir":
        b = NullIf(b, 0, output_field=_decimal_operando())  # divisão por zero → célula vazia
    saida = models.DecimalField(max_digits=_DIGITOS, decimal_places=casas)
    expressao = ExpressionWrapper(
        Round(OPERACOES_CALCULADAS[definicao["operacao"]](a, b), casas, output_field=saida),
        output_field=saida,
    )
    nome = definicao["nome"]
    return {
        "name": nome,
        "label": definicao.get("label") or _rotulo(nome.replace("_", " ")),
        "tipo": "decimal",
        "ordenavel": True,
        "buscavel": False,
        "filtravel": False,
        "totalizar": "",
        "config": {"casas": casas},
        "opcoes": None,
        "_field": saida,
        "_expressao": expressao,
    }


def gerar_colunas_calculadas(Model, calculadas, nomes_ocupados) -> list[dict]:
    """Valida e monta as colunas calculadas (ValueError/PermissionError se inválidas)."""
    validar_calculadas(Model, calculadas or [], nomes_ocupados)
    return [coluna_calculada(d) for d in calculadas or []]


def eh_calculada(coluna: dict) -> bool:
    return "_expressao" in coluna


def valor_calculado(coluna: dict, valor):
    """
    Decimal com as casas da definição. O banco nem sempre devolve assim (o
    SQLite devolve float/inteiro: "31.5", "100"); o Postgres devolveria "31.50".
    """
    if valor is None:
        return None
    return Decimal(str(valor)).quantize(Decimal(1).scaleb(-coluna["_field"].decimal_places))
