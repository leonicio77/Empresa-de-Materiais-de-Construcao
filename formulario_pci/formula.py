"""
formulario_pci.formula
=======================
Fórmula dos campos calculados. O texto digitado no Admin vira uma árvore
JSON só aqui (parser descendente recursivo, sem eval); a árvore vai no
schema e é avaliada aqui (gravação) e no front (regras.ts) com o mesmo
algoritmo — casos compartilhados em frontend/src/regras/casos_formula.json.

    expr   := termo (("+" | "-") termo)*
    termo  := fator (("*" | "/") fator)*
    fator  := numero | campo | "soma" "(" inline "." campo ")" | "(" expr ")" | "-" fator

Árvore: {"num": "1.5"} | {"campo": "x"} | {"soma": {"inline", "campo"}} |
{"op": "+-*/", "a", "b"} | {"neg": nó}.
"""

import re
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

_TOKEN = re.compile(r"\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\S))")
_SIMBOLOS = set("+-*/().")
_FIM = "fim"


class ErroFormula(ValueError):
    """Sintaxe inválida; a mensagem é para quem configura no Admin."""


def _tokens(texto: str) -> list[tuple[str, str, int]]:
    """(tipo, valor, posição): tipo é "num", "nome" ou o próprio símbolo."""
    tokens = []
    texto = texto.rstrip()
    posicao = 0
    while posicao < len(texto):
        achado = _TOKEN.match(texto, posicao)
        numero, nome, simbolo = achado.groups()
        inicio = achado.start(achado.lastindex)
        if numero is not None:
            tokens.append(("num", numero, inicio))
        elif nome is not None:
            tokens.append(("nome", nome, inicio))
        elif simbolo in _SIMBOLOS:
            tokens.append((simbolo, simbolo, inicio))
        else:
            raise ErroFormula(f"Caractere inesperado '{simbolo}' na posição {inicio + 1}.")
        posicao = achado.end()
    return tokens


class _Parser:
    def __init__(self, texto: str):
        self.tokens = _tokens(texto)
        self.indice = 0

    def atual(self) -> tuple[str, str, int]:
        return self.tokens[self.indice] if self.indice < len(self.tokens) else (_FIM, "", -1)

    def erro(self):
        tipo, valor, posicao = self.atual()
        if tipo == _FIM:
            raise ErroFormula("Fórmula incompleta.")
        raise ErroFormula(f"'{valor}' inesperado na posição {posicao + 1}.")

    def consumir(self, tipo: str) -> str:
        if self.atual()[0] != tipo:
            self.erro()
        valor = self.atual()[1]
        self.indice += 1
        return valor

    def parse(self) -> dict:
        if not self.tokens:
            raise ErroFormula("Fórmula vazia.")
        no = self.expr()
        if self.atual()[0] != _FIM:
            self.erro()
        return no

    def expr(self) -> dict:
        no = self.termo()
        while self.atual()[0] in ("+", "-"):
            op = self.consumir(self.atual()[0])
            no = {"op": op, "a": no, "b": self.termo()}
        return no

    def termo(self) -> dict:
        no = self.fator()
        while self.atual()[0] in ("*", "/"):
            op = self.consumir(self.atual()[0])
            no = {"op": op, "a": no, "b": self.fator()}
        return no

    def fator(self) -> dict:
        tipo, valor, _ = self.atual()
        if tipo == "num":
            self.indice += 1
            return {"num": valor}
        if tipo == "-":
            self.indice += 1
            return {"neg": self.fator()}
        if tipo == "(":
            self.indice += 1
            no = self.expr()
            self.consumir(")")
            return no
        if tipo == "nome":
            self.indice += 1
            if valor == "soma" and self.atual()[0] == "(":
                self.indice += 1
                inline = self.consumir("nome")
                self.consumir(".")
                campo = self.consumir("nome")
                self.consumir(")")
                return {"soma": {"inline": inline, "campo": campo}}
            return {"campo": valor}
        self.erro()


def parse(texto: str) -> dict:
    """Árvore da fórmula. ErroFormula se a sintaxe for inválida."""
    return _Parser(texto).parse()


def referencias(no: dict) -> tuple[set[str], set[tuple[str, str]]]:
    """(campos usados, {(inline, coluna)} das somas)."""
    campos, somas = set(), set()

    def visitar(n):
        if "campo" in n:
            campos.add(n["campo"])
        elif "soma" in n:
            somas.add((n["soma"]["inline"], n["soma"]["campo"]))
        elif "neg" in n:
            visitar(n["neg"])
        elif "op" in n:
            visitar(n["a"])
            visitar(n["b"])

    visitar(no)
    return campos, somas


def _numero(valor) -> Decimal | None:
    if valor is None or isinstance(valor, bool) or not isinstance(valor, (int, float, str, Decimal)):
        return None
    try:
        numero = Decimal(str(valor).strip())
    except InvalidOperation:
        return None
    return numero if numero.is_finite() else None


def avaliar(no: dict, valores: dict, linhas: dict | None = None) -> Decimal | None:
    """Valor da fórmula; vazio (None) se algum campo estiver vazio ou houver divisão por zero."""
    if "num" in no:
        return Decimal(no["num"])
    if "campo" in no:
        return _numero(valores.get(no["campo"]))
    if "soma" in no:
        total = Decimal(0)
        for linha in (linhas or {}).get(no["soma"]["inline"], []):
            valor = _numero(linha.get(no["soma"]["campo"]))
            if valor is not None:
                total += valor
        return total
    if "neg" in no:
        valor = avaliar(no["neg"], valores, linhas)
        return None if valor is None else -valor
    a = avaliar(no["a"], valores, linhas)
    b = avaliar(no["b"], valores, linhas)
    if a is None or b is None:
        return None
    if no["op"] == "+":
        return a + b
    if no["op"] == "-":
        return a - b
    if no["op"] == "*":
        return a * b
    return None if b == 0 else a / b


def arredondar(valor: Decimal | None, casas: int | None) -> Decimal | None:
    """Meio para cima (para longe do zero), nas casas do campo destino; None = sem arredondar."""
    if valor is None or casas is None:
        return valor
    return valor.quantize(Decimal(1).scaleb(-casas), rounding=ROUND_HALF_UP)
