"""
paginas_pci.permissoes
======================
Permissão de página e de item de menu. Sem pci_auth: codename do Django
("app_label.codename", ex.: "app.view_produto"), o mesmo de user.has_perm().
Com pci_auth: código "dominio.acao" (ex.: "produto.ver").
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
            raise ValidationError("Use o formato dominio.acao em minúsculas (ex.: produto.ver).")
        catalogo = conf.valor("PERMISSOES")
        if catalogo and valor not in catalogo:
            raise ValidationError(f"A permissão '{valor}' não está no catálogo do serviço.")
        return
    app_label, _, codename = valor.partition(".")
    if not app_label or not codename:
        raise ValidationError("Use o formato app_label.codename (ex.: app.view_produto).")
    if not Permission.objects.filter(content_type__app_label=app_label, codename=codename).exists():
        raise ValidationError(f"A permissão '{valor}' não existe.")


def pode_ver_pagina(usuario, pagina) -> bool:
    """Página pública ou sem permissão: qualquer um. Senão, `pode` (superusuário sempre pode)."""
    if pagina.publica or not pagina.permissao:
        return True
    return pode(usuario, pagina.permissao)


def permissoes_do_usuario(usuario) -> tuple[bool, list[str]]:
    """(ve_tudo, códigos) para a casca. ve_tudo: superusuário, ou pci_auth sem EXIGIR_PERMISSOES."""
    if not _pci_auth_ativo():
        if usuario.is_superuser:
            return True, []
        return False, sorted(usuario.get_all_permissions())
    from pci_auth import conf

    if usuario.is_superuser or not conf.valor("EXIGIR_PERMISSOES"):
        return True, []
    return False, sorted(c for c in conf.valor("PERMISSOES") if pode(usuario, c))
