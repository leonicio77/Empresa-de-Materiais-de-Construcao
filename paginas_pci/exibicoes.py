"""
paginas_pci.exibicoes
=====================
Ponte entre o bloco "exibicao" e o componente exibicao_pci — o único
lugar que decide se a exibição de um bloco está disponível. Usado pela
serialização da página (erro vira mensagem no bloco) e pela validação do
admin (erro vira ValidationError). Mesmo desenho de formularios.py.
"""

from django.apps import apps


class ExibicaoDoBlocoIndisponivel(Exception):
    """Configuração do bloco inválida ou exibição indisponível. A mensagem é segura para o navegador."""


def exibicao_do_bloco(configuracao: dict, pagina_publica: bool) -> dict:
    """Exibição pronta para embutir no JSON do bloco (ver exibicao_pci.schema.exibicao_para_embutir)."""
    slug = (configuracao or {}).get("exibicao_slug")
    if not slug:
        raise ExibicaoDoBlocoIndisponivel("Bloco de exibição sem 'exibicao_slug' configurado.")
    if not apps.is_installed("exibicao_pci"):
        raise ExibicaoDoBlocoIndisponivel("O componente exibicao_pci não está instalado.")

    from exibicao_pci.schema import ExibicaoIndisponivel, exibicao_para_embutir

    try:
        return exibicao_para_embutir(slug, exigir_publico=pagina_publica)
    except ExibicaoIndisponivel as e:
        raise ExibicaoDoBlocoIndisponivel(str(e)) from e


def prefixo_api_exibicao() -> str:
    """Prefixo das URLs de dados do exibicao_pci (o SW as manda sempre para a rede), ou '' sem o app."""
    if not apps.is_installed("exibicao_pci"):
        return ""
    from exibicao_pci.schema import prefixo_api

    return prefixo_api()
