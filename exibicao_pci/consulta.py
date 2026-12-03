"""
exibicao_pci.consulta
======================
A consulta de uma exibição: parâmetros da URL → queryset seguro →
linhas serializadas (JSON) ou CSV.

Nada que vem do navegador chega cru ao ORM: busca só nas colunas
buscáveis, filtros só nas colunas filtráveis (com o operador do tipo do
campo), ordenação só por colunas ordenáveis (ou a pk). Parâmetro de
ordenação desconhecido é ignorado; filtro desconhecido ou valor inválido
é recusado (ErroConsulta → 400), para o usuário não ver dados sem o
filtro que pediu achando que ele foi aplicado.

Ordem: consulta base (fonte registrada, ou Model.objects.all() +
Exibicao.filtros) → @register_queryset_filter → colunas calculadas
(annotate) → busca → filtros do
usuário → totais → ordenação → paginação.
"""

import csv
import io
import math
from dataclasses import dataclass, field as campo_dataclass
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Avg, Count, Max, Min, Q, Sum
from django.utils import timezone

from exibicao_pci import auto_schema, registry
from exibicao_pci.schema import campo_id, colunas_efetivas, validar_ordenacao

PREFIXO_FILTRO = "f."
SUFIXOS_INTERVALO = ("__gte", "__lte")
MAX_BUSCA = 200

_AGREGACOES = {"soma": Sum, "media": Avg, "min": Min, "max": Max, "contagem": Count}
_VERDADEIROS = {"true", "1", "sim"}
_FALSOS = {"false", "0", "nao", "não"}


class ErroConsulta(ValueError):
    """Parâmetro inválido vindo do navegador. A mensagem é segura para exibir."""


def max_paginacao() -> int:
    return getattr(settings, "EXIBICAO_PCI_MAX_PAGINACAO", 200)


def max_exportacao() -> int:
    return getattr(settings, "EXIBICAO_PCI_MAX_EXPORTACAO", 10_000)


def max_offline() -> int:
    return getattr(settings, "EXIBICAO_PCI_MAX_OFFLINE", 2000)


def limite_offline(exibicao) -> int:
    """Quantos registros o aparelho baixa para usar sem internet (0 = não baixa)."""
    if exibicao.offline_limite is None:
        return max_offline()
    return min(exibicao.offline_limite, max_offline())


# ──────────────────────────────────────────────
# Parâmetros
# ──────────────────────────────────────────────

@dataclass
class Parametros:
    pagina: int = 1
    busca: str = ""
    ordenar: str = ""
    filtros: dict = campo_dataclass(default_factory=dict)
    colunas: list = campo_dataclass(default_factory=list)


def ler_parametros(query) -> Parametros:
    """?pagina=2&busca=abc&ordenar=-nome&f.preco__gte=10&f.ativo=true&colunas=nome,preco"""
    try:
        pagina = max(1, int(query.get("pagina", 1)))
    except (TypeError, ValueError):
        pagina = 1
    filtros = {}
    for chave in query:
        if chave.startswith(PREFIXO_FILTRO):
            valor = query.get(chave, "").strip()
            if valor:
                filtros[chave.removeprefix(PREFIXO_FILTRO)] = valor
    return Parametros(
        pagina=pagina,
        busca=query.get("busca", "").strip()[:MAX_BUSCA],
        ordenar=query.get("ordenar", "").strip(),
        filtros=filtros,
        colunas=[c for c in query.get("colunas", "").split(",") if c],
    )


# ──────────────────────────────────────────────
# Queryset
# ──────────────────────────────────────────────

def queryset_base(exibicao, request, Model):
    """Fonte registrada (ou Model.objects.all() + filtros fixos), depois o filtro registrado."""
    fonte = registry.fonte_de_exibicao(exibicao.slug)
    if fonte is not None:
        queryset = fonte(request, exibicao)
        if queryset.model is not Model:
            raise TypeError(f"A fonte de '{exibicao.slug}' devolveu {queryset.model._meta.label}, não {Model._meta.label}.")
    else:
        queryset = Model._default_manager.all()
        for filtro in exibicao.filtros or []:
            queryset = queryset.filter(**{filtro["campo"]: filtro.get("valor")})
    filtro_registrado = registry.filtro_de_queryset(exibicao.slug)
    return filtro_registrado(queryset, request) if filtro_registrado else queryset


def aplicar_busca(queryset, colunas: list[dict], busca: str):
    condicao = Q()
    for coluna in colunas:
        if coluna["buscavel"]:
            condicao |= Q(**{f"{coluna['name']}__icontains": busca})
    return queryset.filter(condicao) if condicao else queryset


def _separar_operador(chave: str) -> tuple[str, str]:
    for sufixo in SUFIXOS_INTERVALO:
        if chave.endswith(sufixo):
            return chave.removesuffix(sufixo), sufixo
    return chave, ""


def _valor_de_escolha(coluna: dict, bruto: str):
    for opcao in coluna["opcoes"] or []:
        if str(opcao["value"]) == bruto:
            return opcao["value"]
    raise ErroConsulta(f"Valor inválido no filtro de '{coluna['label']}'.")


def _condicao_do_filtro(coluna: dict, operador: str, bruto: str) -> dict:
    nome, tipo, field = coluna["name"], coluna["filtro"], coluna["_field"]
    invalido = ErroConsulta(f"Valor inválido no filtro de '{coluna['label']}'.")

    if tipo in ("texto", "booleano", "escolha") and operador:
        raise ErroConsulta(f"O filtro de '{coluna['label']}' não aceita intervalo.")
    if tipo in ("numero", "data") and not operador:
        raise ErroConsulta(f"O filtro de '{coluna['label']}' usa __gte / __lte.")

    if tipo == "texto":
        return {f"{nome}__icontains": bruto[:MAX_BUSCA]}
    if tipo == "booleano":
        if bruto.lower() in _VERDADEIROS:
            return {nome: True}
        if bruto.lower() in _FALSOS:
            return {nome: False}
        raise invalido
    if tipo == "escolha":
        return {nome: _valor_de_escolha(coluna, bruto)}
    if tipo == "numero":
        try:
            return {f"{nome}{operador}": field.to_python(bruto.replace(",", "."))}
        except ValidationError:
            raise invalido
    if tipo == "data":
        try:
            dia = date.fromisoformat(bruto[:10])
        except ValueError:
            raise invalido
        # DateTimeField: compara só a data (no fuso do projeto).
        lookup = "__date" if isinstance(field, models.DateTimeField) else ""
        return {f"{nome}{lookup}{operador}": dia}
    raise ErroConsulta(f"A coluna '{coluna['label']}' não é filtrável.")


def aplicar_filtros(queryset, colunas: list[dict], filtros: dict):
    filtraveis = {c["name"]: c for c in colunas if c["filtravel"]}
    for chave, bruto in filtros.items():
        nome, operador = _separar_operador(chave)
        coluna = filtraveis.get(nome)
        if coluna is None:
            raise ErroConsulta(f"Filtro '{chave}' não existe nesta exibição.")
        queryset = queryset.filter(**_condicao_do_filtro(coluna, operador, bruto))
    return queryset


def ordenacao_efetiva(exibicao, colunas: list[dict], pedida: str) -> str:
    """A ordenação pedida, se for válida; senão a padrão da exibição; senão '' (pk)."""
    pk = campo_id(exibicao)
    ordenaveis = {c["name"] for c in colunas if c["ordenavel"]} | {pk}
    if pedida and pedida.removeprefix("-") in ordenaveis:
        return pedida
    return validar_ordenacao(exibicao, colunas)


def _relacoes(colunas: list[dict]) -> list[str]:
    """Caminhos para select_related: as FKs atravessadas e as colunas que são FK."""
    caminhos = set()
    for coluna in colunas:
        if auto_schema.eh_calculada(coluna):
            continue  # o valor vem do annotate
        partes = coluna["name"].split(auto_schema.SEPARADOR)
        if coluna["_field"].is_relation:
            caminhos.add(coluna["name"])
        elif len(partes) > 1:
            caminhos.add(auto_schema.SEPARADOR.join(partes[:-1]))
    return sorted(caminhos)


def _consulta(exibicao, request, parametros: Parametros):
    """(queryset filtrado e ordenado, colunas, ordenação efetiva, totais)."""
    Model = auto_schema.resolver_model(exibicao.auto_model)
    colunas = colunas_efetivas(exibicao)
    queryset = queryset_base(exibicao, request, Model)
    calculadas = {c["name"]: c["_expressao"] for c in colunas if auto_schema.eh_calculada(c)}
    if calculadas:
        queryset = queryset.annotate(**calculadas)
    if exibicao.busca and parametros.busca:
        queryset = aplicar_busca(queryset, colunas, parametros.busca)
    queryset = aplicar_filtros(queryset, colunas, parametros.filtros)
    totais = calcular_totais(queryset, colunas)
    ordenar = ordenacao_efetiva(exibicao, colunas, parametros.ordenar)
    queryset = queryset.order_by(*([ordenar] if ordenar else []), "pk")
    relacoes = _relacoes(colunas)
    if relacoes:
        queryset = queryset.select_related(*relacoes)
    return queryset, colunas, ordenar, totais


# ──────────────────────────────────────────────
# Valores
# ──────────────────────────────────────────────

def valor_bruto(obj, coluna: dict):
    """Valor Python da célula: FK → __str__, choices → rótulo, None se o caminho tiver uma FK vazia."""
    if auto_schema.eh_calculada(coluna):
        return auto_schema.valor_calculado(coluna, getattr(obj, coluna["name"]))
    atual = obj
    for parte in coluna["name"].split(auto_schema.SEPARADOR):
        if atual is None:
            return None
        atual = getattr(atual, parte)
    if atual is None:
        return None
    field = coluna["_field"]
    if field.is_relation:
        return str(atual)
    if field.choices:
        return str(dict(field.flatchoices).get(atual, atual))
    return atual


def serializar(valor):
    """Valor para JSON: datas em ISO (no fuso do projeto), Decimal como string (sem perder precisão)."""
    if isinstance(valor, datetime):
        if timezone.is_aware(valor):
            valor = timezone.localtime(valor)
        return valor.isoformat()
    if isinstance(valor, date):
        return valor.isoformat()
    if isinstance(valor, (Decimal, UUID)):
        return str(valor)
    if valor is None or isinstance(valor, (bool, int, float, str)):
        return valor
    return str(valor)


def calcular_totais(queryset, colunas: list[dict]) -> dict:
    """Agregação do rodapé, sobre todos os registros filtrados (não só a página)."""
    totalizadas = [c for c in colunas if c["totalizar"]]
    if not totalizadas:
        return {}
    # Apelidos posicionais: nomes de coluna podem ter "__", que o ORM não aceita como apelido.
    resultado = queryset.order_by().aggregate(
        **{f"t{i}": _AGREGACOES[c["totalizar"]](c["name"]) for i, c in enumerate(totalizadas)}
    )
    totais = {}
    for i, coluna in enumerate(totalizadas):
        valor = resultado[f"t{i}"]
        if auto_schema.eh_calculada(coluna) and coluna["totalizar"] != "contagem":
            valor = auto_schema.valor_calculado(coluna, valor)
        totais[coluna["name"]] = serializar(valor)
    return totais


# ──────────────────────────────────────────────
# JSON
# ──────────────────────────────────────────────

def consultar(exibicao, request) -> dict:
    """
    Página de dados no contrato do front-end:
    {"linhas", "total", "pagina", "total_paginas", "ordenar", "totais"}.
    Cada linha traz a pk (Exibicao → campo_id) e uma chave por coluna.
    """
    parametros = ler_parametros(request.GET)
    queryset, colunas, ordenar, totais = _consulta(exibicao, request, parametros)

    por_pagina = max(1, min(exibicao.paginacao, max_paginacao()))
    total = queryset.count()
    total_paginas = max(1, math.ceil(total / por_pagina))
    pagina = min(parametros.pagina, total_paginas)
    inicio = (pagina - 1) * por_pagina
    pk = campo_id(exibicao)

    linhas = [
        {pk: serializar(obj.pk), **{c["name"]: serializar(valor_bruto(obj, c)) for c in colunas}}
        for obj in queryset[inicio:inicio + por_pagina]
    ]
    return {
        "linhas": linhas,
        "total": total,
        "pagina": pagina,
        "total_paginas": total_paginas,
        "ordenar": ordenar,
        "totais": totais,
    }


def consultar_para_offline(exibicao, request) -> dict:
    """
    Cópia para usar sem internet (?tudo=1): os primeiros `limite_offline`
    registros na ordenação padrão, sem busca nem filtros do usuário, numa
    página só. O front filtra, ordena e pagina no aparelho. `completo` diz
    se veio tudo (sem isso, os totais e a contagem do aparelho são parciais);
    `totais` é o do servidor, sobre todos os registros.
    """
    limite = limite_offline(exibicao)
    if limite == 0:
        raise ErroConsulta("Esta exibição não é baixada para uso sem internet.")
    queryset, colunas, ordenar, totais = _consulta(exibicao, request, Parametros())
    pk = campo_id(exibicao)
    objetos = list(queryset[:limite + 1])
    completo = len(objetos) <= limite
    linhas = [
        {pk: serializar(obj.pk), **{c["name"]: serializar(valor_bruto(obj, c)) for c in colunas}}
        for obj in objetos[:limite]
    ]
    return {
        "linhas": linhas,
        "total": len(linhas) if completo else queryset.count(),
        "pagina": 1,
        "total_paginas": 1,
        "ordenar": ordenar,
        "totais": totais,
        "completo": completo,
    }


# ──────────────────────────────────────────────
# CSV
# ──────────────────────────────────────────────

_INICIO_DE_FORMULA = ("=", "+", "-", "@", "\t", "\r")


def _celula_csv(valor) -> str:
    """Formato do Excel em pt-BR: vírgula decimal, datas dd/mm/aaaa, Sim/Não."""
    if valor is None:
        return ""
    if isinstance(valor, bool):
        return "Sim" if valor else "Não"
    if isinstance(valor, datetime):
        if timezone.is_aware(valor):
            valor = timezone.localtime(valor)
        return valor.strftime("%d/%m/%Y %H:%M")
    if isinstance(valor, date):
        return valor.strftime("%d/%m/%Y")
    if isinstance(valor, (int, Decimal, float)):
        # Número não é fórmula: "-5" sai sem o apóstrofo.
        return str(valor).replace(".", ",")
    texto = str(valor)
    # Texto que o Excel executaria como fórmula (CSV injection).
    return "'" + texto if texto.startswith(_INICIO_DE_FORMULA) else texto


def exportar_csv(exibicao, request) -> str:
    """
    CSV (separador ';', BOM UTF-8 para o Excel) com a busca, os filtros e a
    ordenação da URL, sem paginação. `colunas=a,b` restringe às colunas
    visíveis para o usuário. ErroConsulta se passar de EXIBICAO_PCI_MAX_EXPORTACAO.
    """
    parametros = ler_parametros(request.GET)
    queryset, colunas, _, _ = _consulta(exibicao, request, parametros)
    if parametros.colunas:
        pedidas = set(parametros.colunas)
        colunas = [c for c in colunas if c["name"] in pedidas] or colunas

    total = queryset.count()
    if total > max_exportacao():
        raise ErroConsulta(
            f"São {total} registros; o limite da exportação é {max_exportacao()}. Use a busca ou os filtros para reduzir."
        )

    saida = io.StringIO()
    saida.write("﻿")
    escritor = csv.writer(saida, delimiter=";", lineterminator="\r\n")
    escritor.writerow([c["label"] for c in colunas])
    for obj in queryset.iterator(chunk_size=500):
        escritor.writerow([_celula_csv(valor_bruto(obj, c)) for c in colunas])
    return saida.getvalue()
