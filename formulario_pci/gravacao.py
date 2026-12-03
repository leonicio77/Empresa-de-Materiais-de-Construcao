"""
formulario_pci.gravacao
========================
Validação e gravação do formulário: mestre (auto_model) + linhas dos
inlines, com ModelSerializers dinâmicos restritos ao schema efetivo. A
view (views.py) cuida só de HTTP, acesso e idempotência.
"""

import copy
import logging
from dataclasses import dataclass

from django.core.exceptions import ValidationError as ErroDjango
from django.db import models
from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework import serializers

from formulario_pci import auto_schema, regras, registry
from formulario_pci.schema import campos_e_inlines, campos_efetivos, inlines_efetivos

logger = logging.getLogger(__name__)


def serializer_dinamico(Model, nomes_campos: list[str]):
    """Monta um ModelSerializer restrito aos campos do schema efetivo."""
    Meta = type("Meta", (), {"model": Model, "fields": nomes_campos})
    return type("_FormularioSerializer", (serializers.ModelSerializer,), {"Meta": Meta})


def queryset_de_opcoes(formulario, field, request, nome: str | None = None):
    """
    Registros que podem ser escolhidos num campo relacional: limit_choices_to
    + filtro registrado. `nome`: nome do campo no formulário — qualificado
    ("itens.produto") nas linhas de um inline.
    """
    queryset = field.related_model._default_manager.complex_filter(field.get_limit_choices_to())
    filtro = registry.filtro_de_opcoes(formulario.slug, nome or field.name)
    return filtro(queryset, request) if filtro else queryset


def aplicar_filtros_de_opcoes(serializer, formulario, Model, request, prefixo: str = "") -> None:
    """O filtro registrado vale no submit também: um id fora dele é recusado com 400."""
    for nome, campo in serializer.fields.items():
        qualificado = prefixo + nome
        if registry.filtro_de_opcoes(formulario.slug, qualificado) is None:
            continue
        alvo = getattr(campo, "child_relation", campo)  # M2M: ManyRelatedField
        alvo.queryset = queryset_de_opcoes(formulario, Model._meta.get_field(nome), request, qualificado)
        # A mensagem padrão do DRF ("Invalid pk ... object does not exist") chega ao usuário:
        # a opção existia quando a lista foi carregada e saiu do filtro antes do envio.
        alvo.error_messages["does_not_exist"] = OPCAO_INDISPONIVEL


OPCAO_INDISPONIVEL = "Esta opção não está mais disponível. Escolha outra."
CHAVE_REMOVIDOS = "_removidos"
FORMATO_INVALIDO = "Formato inválido."
OPCAO_INVALIDA = "Escolha uma opção válida."
LINHAS_FIXAS = "As linhas deste formulário não podem ser incluídas nem removidas."


def _somente_leitura(campos: list[dict]) -> list[str]:
    return [c["name"] for c in campos if c.get("somenteLeitura")]


def _editaveis(campos: list[dict]) -> list[str]:
    """Campos que o envio grava: o schema menos os só leitura."""
    return [c["name"] for c in campos if not c.get("somenteLeitura")]


def _fixar_somente_leitura(Model, campos: list[dict], dado: dict, instancia) -> dict:
    """
    O valor enviado de um campo só leitura é descartado; as regras (condição e
    cálculo) enxergam o valor do registro (edição) ou nenhum (criação).
    """
    nomes = _somente_leitura(campos)
    if not nomes:
        return dado
    dado = {chave: valor for chave, valor in dado.items() if chave not in nomes}
    if instancia is not None:
        dado.update(_serializer_leitura(Model, nomes)(instancia).data)
    return dado


def _erros_de_opcoes(campos: list[dict], dados: dict) -> dict:
    """Campo com `config.opcoes`: o valor precisa ser uma delas (o serializer não sabe delas)."""
    erros = {}
    for campo in campos:
        if not campo.get("opcoesFixas") or campo.get("somenteLeitura"):
            continue
        valor = dados.get(campo["name"])
        if valor in (None, ""):
            continue
        if str(valor) not in {str(opcao["value"]) for opcao in campo["options"]}:
            erros[campo["name"]] = [OPCAO_INVALIDA]
    return erros


MAX_MB_PADRAO = 5


def _erros_de_arquivos(campos: list[dict], dados: dict) -> dict:
    """Campo `arquivo`: extensão em `config.aceitar` (ex.: ".xml,.json") e até `config.max_mb` MB."""
    erros = {}
    for campo in campos:
        if campo.get("type") != "arquivo" or campo.get("somenteLeitura"):
            continue
        arquivo = dados.get(campo["name"])
        if not hasattr(arquivo, "size") or not hasattr(arquivo, "name"):
            continue  # ausente ou não é arquivo: o serializer recusa
        config = campo.get("config") or {}
        aceitar = [e.strip().lower() for e in str(config.get("aceitar") or "").split(",") if e.strip()]
        if aceitar and not any(arquivo.name.lower().endswith(e) for e in aceitar):
            erros[campo["name"]] = [f"Envie um arquivo {', '.join(aceitar)}."]
            continue
        max_mb = config.get("max_mb") or MAX_MB_PADRAO
        if arquivo.size > max_mb * 1024 * 1024:
            erros[campo["name"]] = [f"O arquivo passa do limite de {max_mb} MB."]
    return erros


class ErrosDeValidacao(Exception):
    """Payload inválido; `erros` no formato do DRF (vira o corpo do 400)."""

    def __init__(self, erros: dict):
        super().__init__("Dados inválidos.")
        self.erros = erros


@dataclass
class LinhasValidadas:
    inline: dict  # item de schema.inlines_efetivos
    serializers: list
    removidas: list


@dataclass
class EnvioValidado:
    mestre: serializers.ModelSerializer
    inlines: list[LinhasValidadas]

    def dados(self) -> dict:
        """Mestre validado + linhas validadas por inline (linha existente leva o "id")."""
        resultado = dict(self.mestre.validated_data)
        for linhas in self.inlines:
            resultado[linhas.inline["name"]] = [
                {**({"id": s.instance.pk} if s.instance is not None else {}), **s.validated_data}
                for s in linhas.serializers
            ]
        return resultado

    def removidos(self) -> dict:
        return {linhas.inline["name"]: [obj.pk for obj in linhas.removidas] for linhas in self.inlines}


def validar(formulario, request, dados, instancia=None) -> EnvioValidado:
    """
    Valida mestre e linhas de todos os inlines e junta os erros. `instancia`
    = edição (linhas com "id" atualizam; "_removidos" apaga). Campos
    escondidos são limpos e calculados recalculados antes. Lança
    ErrosDeValidacao com tudo o que estiver errado de uma vez.
    """
    if not isinstance(dados, dict):
        raise ErrosDeValidacao({"non_field_errors": [FORMATO_INVALIDO]})
    Model = auto_schema.resolver_model(formulario.auto_model)
    campos, inlines_do_formulario = campos_e_inlines(formulario)
    dados = _fixar_somente_leitura(Model, campos, dados, instancia)
    dados = _aplicar_regras(Model, campos, inlines_do_formulario, dados, instancia)
    mestre = serializer_dinamico(Model, _editaveis(campos))(instance=instancia, data=dados)
    aplicar_filtros_de_opcoes(mestre, formulario, Model, request)
    erros = {} if mestre.is_valid() else dict(mestre.errors)
    for nome, mensagens in {**_erros_de_opcoes(campos, dados), **_erros_de_arquivos(campos, dados)}.items():
        erros.setdefault(nome, mensagens)

    removidos = dados.get(CHAVE_REMOVIDOS) or {}
    if not isinstance(removidos, dict):
        erros[CHAVE_REMOVIDOS] = [FORMATO_INVALIDO]
        removidos = {}
    elif removidos and instancia is None:
        erros[CHAVE_REMOVIDOS] = ["Só vale na edição."]
        removidos = {}

    inlines = []
    for inline in inlines_do_formulario:
        linhas, erro = _validar_linhas(
            formulario, request, inline, dados.get(inline["name"]), removidos.get(inline["name"]), instancia,
        )
        if erro is not None:
            erros[inline["name"]] = erro
        inlines.append(linhas)

    if erros:
        raise ErrosDeValidacao(erros)
    return EnvioValidado(mestre, inlines)


def _aplicar_regras(Model, campos, inlines, dados: dict, instancia) -> dict:
    """
    Cópia dos dados com escondidos limpos e calculados recalculados: primeiro
    as linhas de cada inline, depois o mestre (que soma as linhas finais).
    """
    dados = dict(dados)
    linhas = {}
    for inline in inlines:
        brutas = dados.get(inline["name"])
        if not isinstance(brutas, list) or not all(isinstance(linha, dict) for linha in brutas):
            continue  # formato inválido: _validar_linhas recusa
        brutas = _linhas_com_somente_leitura(inline, brutas, instancia)
        atributos = regras.atributos_de(inline["fields"], inline["model"], brutas)  # uma consulta para todas as linhas
        processadas = [
            regras.aplicar(inline["fields"], inline["model"], linha, atributos=atributos) for linha in brutas
        ]
        dados[inline["name"]] = processadas
        linhas[inline["name"]] = processadas + _linhas_mantidas(inline, processadas, dados, instancia)
    return regras.aplicar(campos, Model, dados, linhas)


def _linhas_com_somente_leitura(inline, brutas: list[dict], instancia) -> list[dict]:
    """_fixar_somente_leitura em cada linha: a existente usa os valores dela."""
    if not _somente_leitura(inline["fields"]):
        return brutas
    existentes = {}
    if instancia is not None:
        existentes = {
            str(o.pk): o for o in inline["model"]._default_manager.filter(**{inline["fk_pai"]: instancia})
        }
    return [
        _fixar_somente_leitura(
            inline["model"], inline["fields"], linha,
            existentes.get(str(linha.get("id"))) if linha.get("id") not in (None, "") else None,
        )
        for linha in brutas
    ]


def _linhas_mantidas(inline, enviadas: list[dict], dados: dict, instancia) -> list[dict]:
    """Na edição, linha existente que não veio nem foi removida fica — e conta na soma."""
    if instancia is None:
        return []
    fora = {str(linha["id"]) for linha in enviadas if linha.get("id") not in (None, "")}
    removidos = dados.get(CHAVE_REMOVIDOS)
    ids_removidos = removidos.get(inline["name"]) if isinstance(removidos, dict) else None
    if isinstance(ids_removidos, list):
        fora |= {str(pk) for pk in ids_removidos}
    pk = inline["model"]._meta.pk.attname
    existentes = inline["model"]._default_manager.filter(**{inline["fk_pai"]: instancia}).values()
    return [linha for linha in existentes if str(linha[pk]) not in fora]


def _validar_linhas(formulario, request, inline, brutas, ids_removidos, instancia):
    """(LinhasValidadas, erro): erro é lista de mensagens (bloco) ou lista de dicts (por linha)."""
    vazio = LinhasValidadas(inline, [], [])
    brutas = [] if brutas is None else brutas
    ids_removidos = [] if ids_removidos is None else ids_removidos
    if (
        not isinstance(brutas, list)
        or not all(isinstance(linha, dict) for linha in brutas)
        or not isinstance(ids_removidos, list)
    ):
        return vazio, [FORMATO_INVALIDO]
    if inline["config"].linhas_fixas and (
        ids_removidos or any(linha.get("id") in (None, "") for linha in brutas)
    ):
        return vazio, [LINHAS_FIXAS]

    Filho = inline["model"]
    existentes = {}
    if instancia is not None:
        existentes = {str(o.pk): o for o in Filho._default_manager.filter(**{inline["fk_pai"]: instancia})}

    ids_enviados = [str(linha["id"]) for linha in brutas if linha.get("id") not in (None, "")]
    ids_enviados += [str(pk) for pk in ids_removidos]
    if len(ids_enviados) != len(set(ids_enviados)):
        return vazio, ["Item repetido."]

    Serializer = serializer_dinamico(Filho, _editaveis(inline["fields"]))
    validadas, erros_linhas = [], []
    for bruta in brutas:
        pk = bruta.get("id")
        alvo = None
        if pk not in (None, ""):
            alvo = existentes.get(str(pk))
            if alvo is None:
                erros_linhas.append({"id": ["Item não pertence a este registro."]})
                continue
        serializer = Serializer(instance=alvo, data=bruta)
        aplicar_filtros_de_opcoes(serializer, formulario, Filho, request, prefixo=f"{inline['name']}.")
        erros_linhas.append({} if serializer.is_valid() else dict(serializer.errors))
        validadas.append(serializer)

    removidas = [existentes.get(str(pk)) for pk in ids_removidos]
    if any(obj is None for obj in removidas):
        return vazio, ["Item removido não pertence a este registro."]
    atualizadas = {s.instance.pk for s in validadas if s.instance is not None}
    if any(obj.pk in atualizadas for obj in removidas):
        return vazio, ["Um item não pode ser alterado e removido ao mesmo tempo."]

    config = inline["config"]
    total = len(existentes) - len(removidas) + sum(1 for s in validadas if s.instance is None)
    if total < config.min_linhas:
        return vazio, [f"Mínimo de {config.min_linhas} item(ns)."]
    if config.max_linhas is not None and total > config.max_linhas:
        return vazio, [f"Máximo de {config.max_linhas} item(ns)."]
    if any(erros_linhas):
        return vazio, erros_linhas
    return LinhasValidadas(inline, validadas, removidas), None


def gravar(envio: EnvioValidado):
    """Grava mestre e linhas (chamar dentro de transaction.atomic). Devolve o mestre."""
    mestre = envio.mestre.save()
    for linhas in envio.inlines:
        for obj in linhas.removidas:
            obj.delete()
        for serializer in linhas.serializers:
            serializer.save(**{linhas.inline["fk_pai"]: mestre})
    return mestre


def queryset_de_edicao(formulario, request):
    """Registros editáveis: todos do auto_model, passados pelo @register_edit_filter se houver."""
    Model = auto_schema.resolver_model(formulario.auto_model)
    queryset = Model._default_manager.all()
    filtro = registry.filtro_de_edicao(formulario.slug)
    return filtro(queryset, request) if filtro else queryset


def registro_para_edicao(formulario, pk_bruto: str, request):
    """O registro a editar; Http404 se não existe, a pk é inválida ou está fora do filtro."""
    queryset = queryset_de_edicao(formulario, request)
    try:
        pk = queryset.model._meta.pk.to_python(pk_bruto)
    except ErroDjango:
        raise Http404
    return get_object_or_404(queryset, pk=pk)


def _serializer_leitura(Model, nomes: list[str]):
    """Como serializer_dinamico, mas decimais saem como número (o front os trata como number)."""
    decimais = [n for n in nomes if isinstance(Model._meta.get_field(n), models.DecimalField)]
    Meta = type("Meta", (), {
        "model": Model,
        "fields": nomes,
        "extra_kwargs": {n: {"coerce_to_string": False} for n in decimais},
    })
    return type("_LeituraSerializer", (serializers.ModelSerializer,), {"Meta": Meta})


def dados_do_registro(formulario, instancia, request=None) -> dict:
    """
    {...mestre, "<relacao>": [{"id", ...}]} no mesmo formato que o front envia,
    passado pelo @register_edit_initial do formulário, se houver.
    """
    dados = _dados_do_registro(formulario, instancia)
    ajuste = registry.ajuste_inicial_de_edicao(formulario.slug)
    if ajuste is None:
        return dados
    try:
        ajustados = ajuste(copy.deepcopy(dados), instancia, request)
    except Exception:
        logger.exception("formulario_pci: ajuste inicial da edição do formulário '%s' falhou.", formulario.slug)
        return dados
    if not isinstance(ajustados, dict):
        logger.error("formulario_pci: ajuste inicial da edição do formulário '%s' não devolveu um dict.", formulario.slug)
        return dados
    return ajustados


def _dados_do_registro(formulario, instancia) -> dict:
    nomes = [c["name"] for c in campos_efetivos(formulario)]
    dados = dict(_serializer_leitura(type(instancia), nomes)(instancia).data)
    for inline in inlines_efetivos(formulario):
        Serializer = _serializer_leitura(inline["model"], inline["nomes"])
        linhas = inline["model"]._default_manager.filter(**{inline["fk_pai"]: instancia}).order_by("pk")
        dados[inline["name"]] = [{"id": linha.pk, **Serializer(linha).data} for linha in linhas]
    return dados
