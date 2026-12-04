import re

from django.core.exceptions import ValidationError


def validar_cpf_cnpj(valor):
    doc = re.sub(r"[.\-/\s]", "", valor).upper()
    erro = ValidationError("CPF ou CNPJ inválido.")

    if len(set(doc)) == 1:
        raise erro

    if re.fullmatch(r"\d{11}", doc):  # CPF
        for n in (9, 10):
            soma = sum(int(doc[i]) * (n + 1 - i) for i in range(n))
            if soma * 10 % 11 % 10 != int(doc[n]):
                raise erro
    elif re.fullmatch(r"[0-9A-Z]{12}\d{2}", doc):  # CNPJ
        pesos = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        for n in (12, 13):
            soma = sum((ord(c) - 48) * p for c, p in zip(doc[:n], pesos[-n:]))
            resto = soma % 11
            if (0 if resto < 2 else 11 - resto) != int(doc[n]):
                raise erro
    else:
        raise erro