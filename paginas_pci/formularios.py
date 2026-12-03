"""
paginas_pci.formularios
=======================
Ponte entre o bloco "formulario" e o componente formulario_pci — o único
lugar que decide se o formulário de um bloco está disponível. Usado pela
serialização da página (erro vira mensagem no bloco) e pela validação do
admin (erro vira ValidationError).
"""

from django.apps import apps


class FormularioDoBlocoIndisponivel(Exception):
    """Configuração do bloco inválida ou formulário indisponível. A mensagem é segura para o navegador."""


def formulario_do_bloco(configuracao: dict, pagina_publica: bool) -> dict:
    """Formulário pronto para embutir no JSON do bloco (ver formulario_pci.schema.formulario_para_embutir)."""
    slug = (configuracao or {}).get("formulario_slug")
    if not slug:
        raise FormularioDoBlocoIndisponivel("Bloco de formulário sem 'formulario_slug' configurado.")
    if not apps.is_installed("formulario_pci"):
        raise FormularioDoBlocoIndisponivel("O componente formulario_pci não está instalado.")

    from formulario_pci.schema import FormularioIndisponivel, formulario_para_embutir

    try:
        return formulario_para_embutir(slug, exigir_publico=pagina_publica)
    except FormularioIndisponivel as e:
        raise FormularioDoBlocoIndisponivel(str(e)) from e
