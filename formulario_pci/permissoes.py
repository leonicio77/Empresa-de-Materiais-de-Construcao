"""
formulario_pci.permissoes
=========================
Código de permissão exigido por um formulário (Django ou pci_auth). Cópia
própria do componente: o formulario_pci é copiado para os serviços sem o
paginas_pci.
"""

import re

from django.apps import apps
from django.contrib.auth.models import Permission
from django.core.exceptions import ValidationError

_FORMATO_PCI_AUTH = re.compile(r"^[a-z0-9_]+\.[a-z0-9_]+$")


def _pci_auth_ativo() -> bool:
    """True quando o serviço usa o pci_auth (permissões "dominio.acao" do AuthService)."""
    return apps.is_installed("pci_auth")


def pode(usuario, codigo: str) -> bool:
    """Anônimo ou inativo nunca pode; com pci_auth decide ele, senão user.has_perm."""
    if not (usuario and usuario.is_authenticated and usuario.is_active):
        return False
    if _pci_auth_ativo():
        from pci_auth.permissoes import pode as pode_pci_auth

        return bool(pode_pci_auth(usuario, codigo))
    return bool(usuario.has_perm(codigo))


def validar_codename(valor: str) -> None:
    """Validador de campo (nome fixo: as migrations o referenciam). Vazio passa.

    Sem pci_auth: "app_label.codename" existente. Com pci_auth: "dominio.acao" e,
    se o catálogo PCI_AUTH["PERMISSOES"] não estiver vazio, pertencente a ele.
    """
    if not valor:
        return
    if _pci_auth_ativo():
        from pci_auth import conf

        if not _FORMATO_PCI_AUTH.match(valor):
            raise ValidationError("Use o formato dominio.acao em minúsculas (ex.: produto.criar).")
        catalogo = conf.valor("PERMISSOES")
        if catalogo and valor not in catalogo:
            raise ValidationError(f"A permissão '{valor}' não está no catálogo do serviço.")
        return
    app_label, _, codename = valor.partition(".")
    if not app_label or not codename:
        raise ValidationError("Use o formato app_label.codename (ex.: app.add_produto).")
    if not Permission.objects.filter(content_type__app_label=app_label, codename=codename).exists():
        raise ValidationError(f"A permissão '{valor}' não existe.")
