"""
formulario_pci.regras
======================
Campos condicionais (`mostrarSe`) e calculados (`formula`) de um escopo —
os campos do mestre ou os de uma linha de inline, já no formato do schema.
Aqui: validação das regras e aplicação no envio (escondido é limpo,
calculado é recalculado). O front (regras.ts) avalia igual para
mostrar/esconder e para a prévia; o servidor é a referência.
"""

from django.core.exceptions import FieldDoesNotExist, ValidationError
from django.db import models

from formulario_pci import formula

NUMERICOS = {"number", "preco", "peso"}
SEM_VALOR = object()
# `via` de um mostrar_se: caminho de campos do model apontado pela FK
# (ex.: "unidade_medida__sigla"); no máximo 2 saltos de relação + o atributo.
MAX_PARTES_VIA = 3


class ErroRegra(ValueError):
    """Regra inválida. `campo`: o campo com a regra; `atributo`: "mostrar_se" ou "formula"."""

    def __init__(self, campo: str, atributo: str, mensagem: str):
        super().__init__(f"{campo}: {mensagem}")
        self.campo = campo
        self.atributo = atributo
        self.mensagem = mensagem


def normalizar_mostrar_se(nome: str, valor) -> dict | None:
    """{"campo", "valores"[, "via"][, "negar"]} validado; None = sempre visível."""
    if valor is None or valor == "" or valor == {}:
        return None
    if (
        not isinstance(valor, dict)
        or not isinstance(valor.get("campo"), str)
        or not valor["campo"]
        or not isinstance(valor.get("valores"), list)
        or not valor["valores"]
        or not all(isinstance(v, (str, int, float, bool)) for v in valor["valores"])
    ):
        raise ErroRegra(
            nome, "mostrar_se",
            'Use {"campo": "<nome>", "valores": [<valor>, ...]} (opcional: "via": "<campo__atributo>", "negar": true).',
        )
    condicao = {"campo": valor["campo"], "valores": list(valor["valores"])}
    if "via" in valor:
        if not isinstance(valor["via"], str) or not valor["via"].strip():
            raise ErroRegra(nome, "mostrar_se", '"via" deve ser o caminho de um campo, ex.: "unidade_medida__sigla".')
        condicao["via"] = valor["via"].strip()
    if "negar" in valor:
        if not isinstance(valor["negar"], bool):
            raise ErroRegra(nome, "mostrar_se", '"negar" deve ser true ou false.')
        if valor["negar"]:
            condicao["negar"] = True
    return condicao


def validar_via(Relacionado, via: str) -> None:
    """
    ValueError se `via` não resolve em `Relacionado`: campos concretos separados
    por "__", relações só para frente (FK/O2O) e no máximo MAX_PARTES_VIA partes.
    """
    partes = via.split("__")
    if len(partes) > MAX_PARTES_VIA:
        raise ValueError(f"'via' tem mais de {MAX_PARTES_VIA - 1} saltos de relação.")
    atual = Relacionado
    for indice, nome in enumerate(partes):
        try:
            field = atual._meta.get_field(nome)
        except FieldDoesNotExist:
            raise ValueError(f"O campo '{nome}' não existe em {atual.__name__}.")
        if not field.concrete or field.many_to_many:
            raise ValueError(f"'{nome}' não é um campo comparável (relação reversa ou muitos-para-muitos).")
        if indice < len(partes) - 1:
            if not field.is_relation:
                raise ValueError(f"'{nome}' não é uma relação; não dá para seguir adiante.")
            atual = field.related_model


def resolver_vias(Relacionado, pks, vias) -> dict:
    """
    {texto do pk: {via: atributo em texto | None}} para os registros `pks`
    (inválidos, vazios e inexistentes são ignorados). Uma consulta só.
    """
    vias = sorted(set(vias))
    pk_field = Relacionado._meta.pk
    validos = []
    for pk in pks:
        if pk is None or pk == "" or isinstance(pk, (list, dict)):
            continue
        try:
            validos.append(pk_field.to_python(pk))
        except (ValidationError, TypeError, ValueError):
            continue
    if not validos or not vias:
        return {}
    linhas = Relacionado._default_manager.filter(pk__in=validos).values_list("pk", *vias)
    return {
        _texto(linha[0]): {via: (None if valor is None else _texto(valor)) for via, valor in zip(vias, linha[1:])}
        for linha in linhas
    }


def atributos_de(campos: list[dict], Model, conjuntos: list[dict]) -> dict:
    """
    {(campo, via): {texto do pk: atributo}} para as condições com `via` do escopo.
    `conjuntos`: os dicts de valores (o mestre, ou todas as linhas de um inline).
    Uma consulta por campo controlador.
    """
    pedidos: dict[str, set] = {}
    for campo in campos:
        condicao = campo.get("mostrarSe")
        if condicao and condicao.get("via"):
            pedidos.setdefault(condicao["campo"], set()).add(condicao["via"])
    resultado = {}
    for controlador, vias in pedidos.items():
        Relacionado = Model._meta.get_field(controlador).related_model
        por_pk = resolver_vias(Relacionado, [conjunto.get(controlador) for conjunto in conjuntos], vias)
        for via in vias:
            resultado[(controlador, via)] = {pk: atributos[via] for pk, atributos in por_pk.items()}
    return resultado


def _texto(valor) -> str:
    """Igual ao String(v) do front: true/false minúsculos, 3.0 → "3"."""
    if valor is True:
        return "true"
    if valor is False:
        return "false"
    if isinstance(valor, float) and valor.is_integer():
        return str(int(valor))
    return str(valor)


def condicao_casa(condicao: dict, valor) -> bool:
    """
    Valor (ou algum dos valores, num multi) está em `valores`; vazio nunca está.
    Com `negar`, o contrário: casa quando não está (inclusive vazio).
    """
    return _esta_na_lista(condicao, valor) != bool(condicao.get("negar"))


def _esta_na_lista(condicao: dict, valor) -> bool:
    if valor is None or valor == "" or valor == []:
        return False
    aceitos = {_texto(v) for v in condicao["valores"]}
    if isinstance(valor, list):
        return any(_texto(v) in aceitos for v in valor)
    return _texto(valor) in aceitos


def valor_limpo(field):
    """O que gravar num campo escondido; SEM_VALOR se o model não aceita vazio nem tem default."""
    if field.many_to_many:
        return []
    if field.null:
        return None
    if isinstance(field, (models.CharField, models.TextField)) and field.blank:
        return ""
    if field.has_default():
        return field.get_default()
    if isinstance(field, models.BooleanField):
        return False
    return SEM_VALOR


def casas(field) -> int | None:
    """Casas decimais do resultado de um calculado; None = sem arredondar."""
    if isinstance(field, models.DecimalField):
        return field.decimal_places
    if isinstance(field, models.IntegerField):
        return 0
    return None


def _dependencias(campo: dict) -> set[str]:
    dependencias = set()
    if campo.get("mostrarSe"):
        dependencias.add(campo["mostrarSe"]["campo"])
    if campo.get("formula"):
        dependencias |= formula.referencias(campo["formula"])[0]
    return dependencias


def ordem_de_avaliacao(campos: list[dict]) -> list[str]:
    """Campos com regra, cada um depois dos que ele usa. ErroRegra se houver ciclo."""
    por_nome = {c["name"]: c for c in campos}
    estado, ordem = {}, []

    def visitar(nome, caminho):
        if estado.get(nome) == "feito":
            return
        if estado.get(nome) == "visitando":
            ciclo = caminho[caminho.index(nome):] + [nome]
            atributo = "formula" if por_nome[nome].get("formula") else "mostrar_se"
            raise ErroRegra(nome, atributo, f"Ciclo entre campos: {' → '.join(ciclo)}.")
        estado[nome] = "visitando"
        for dependencia in sorted(_dependencias(por_nome[nome])):
            if dependencia in por_nome:
                visitar(dependencia, caminho + [nome])
        estado[nome] = "feito"
        ordem.append(nome)

    for campo in campos:
        visitar(campo["name"], [])
    return [nome for nome in ordem if por_nome[nome].get("mostrarSe") or por_nome[nome].get("formula")]


def validar_escopo(campos: list[dict], Model, colunas_de_inlines: dict | None = None) -> None:
    """
    ErroRegra na primeira regra inválida. `colunas_de_inlines`:
    {relacao: campos da linha} no mestre; None nas linhas (sem soma).
    """
    por_nome = {c["name"]: c for c in campos}
    for campo in campos:
        nome = campo["name"]
        condicao = campo.get("mostrarSe")
        if condicao:
            alvo = condicao["campo"]
            if alvo == nome:
                raise ErroRegra(nome, "mostrar_se", "O campo não pode depender de si mesmo.")
            if alvo not in por_nome:
                raise ErroRegra(nome, "mostrar_se", f"O campo '{alvo}' não está no formulário.")
            if condicao.get("via"):
                controlador = Model._meta.get_field(alvo)
                if not por_nome[alvo].get("fk") or not (controlador.many_to_one or controlador.one_to_one):
                    raise ErroRegra(nome, "mostrar_se", f"'via' só vale em campo de chave estrangeira; '{alvo}' não é.")
                try:
                    validar_via(controlador.related_model, condicao["via"])
                except ValueError as e:
                    raise ErroRegra(nome, "mostrar_se", str(e))
            if valor_limpo(Model._meta.get_field(nome)) is SEM_VALOR:
                raise ErroRegra(
                    nome, "mostrar_se",
                    "Escondido, o campo ficaria sem valor: ele precisa aceitar vazio ou ter um default.",
                )
        if campo.get("formula"):
            _validar_formula(campo, por_nome, colunas_de_inlines)
    ordem_de_avaliacao(campos)


def _validar_formula(campo: dict, por_nome: dict, colunas_de_inlines: dict | None) -> None:
    nome = campo["name"]
    if campo["type"] not in NUMERICOS:
        raise ErroRegra(nome, "formula", "Só campos numéricos podem ser calculados.")
    usados, somas = formula.referencias(campo["formula"])
    for usado in sorted(usados):
        if usado not in por_nome:
            raise ErroRegra(nome, "formula", f"O campo '{usado}' não está no formulário.")
        if por_nome[usado]["type"] not in NUMERICOS:
            raise ErroRegra(nome, "formula", f"O campo '{usado}' não é numérico.")
    if somas and colunas_de_inlines is None:
        raise ErroRegra(nome, "formula", "soma(...) só vale nos campos do formulário principal.")
    for relacao, coluna in sorted(somas):
        if relacao not in colunas_de_inlines:
            raise ErroRegra(nome, "formula", f"O inline '{relacao}' não está no formulário.")
        colunas = {c["name"]: c for c in colunas_de_inlines[relacao]}
        if coluna not in colunas or colunas[coluna]["type"] not in NUMERICOS:
            raise ErroRegra(nome, "formula", f"'{relacao}.{coluna}' não é uma coluna numérica do inline.")


def _valor_da_condicao(condicao: dict, valores: dict, atributos: dict):
    """O que a condição compara: o valor do campo ou, com `via`, o atributo do registro apontado."""
    valor = valores.get(condicao["campo"])
    via = condicao.get("via")
    if not via:
        return valor
    if valor is None or valor == "" or isinstance(valor, (list, dict)):
        return None
    return atributos.get((condicao["campo"], via), {}).get(_texto(valor))


def aplicar(
    campos: list[dict], Model, valores: dict, linhas: dict | None = None, atributos: dict | None = None,
) -> dict:
    """
    Cópia de `valores` com os escondidos limpos e os calculados recalculados.
    `linhas`: {relacao: linhas finais} para as somas do mestre. `atributos`:
    resultado de `atributos_de` (quem chama em várias linhas passa o lote todo,
    para não consultar por linha); None = resolve só para estes `valores`.
    """
    resultado = dict(valores)
    if atributos is None:
        atributos = atributos_de(campos, Model, [valores])
    por_nome = {c["name"]: c for c in campos}
    escondidos = set()
    for nome in ordem_de_avaliacao(campos):
        campo = por_nome[nome]
        condicao = campo.get("mostrarSe")
        if condicao and (
            condicao["campo"] in escondidos
            or not condicao_casa(condicao, _valor_da_condicao(condicao, resultado, atributos))
        ):
            escondidos.add(nome)
            resultado[nome] = valor_limpo(Model._meta.get_field(nome))
        elif campo.get("formula"):
            visiveis = {k: v for k, v in resultado.items() if k not in escondidos}
            valor = formula.avaliar(campo["formula"], visiveis, linhas)
            resultado[nome] = formula.arredondar(valor, campo["config"].get("casas"))
    return resultado
