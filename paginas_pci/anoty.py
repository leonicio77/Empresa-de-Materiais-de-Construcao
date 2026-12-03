"""
paginas_pci.anoty
=================
Ponte entre o bloco "anoty" e o componente anoty_pci (registro rápido por
texto). Usada pela serialização da página (erro vira mensagem no bloco) e
pela validação do admin (erro vira ValidationError). Mesmo desenho de
exibicoes.py.
"""

from django.apps import apps


class AnotyDoBlocoIndisponivel(Exception):
    """Bloco anoty que não pode funcionar. A mensagem é segura para o navegador."""


def anoty_do_bloco(configuracao: dict, pagina_publica: bool) -> dict:
    """URLs da API e aplicação do bloco (ver anoty_pci.embutir.anoty_para_embutir)."""
    if not apps.is_installed("anoty_pci"):
        raise AnotyDoBlocoIndisponivel("O componente anoty_pci não está instalado.")
    if pagina_publica:
        raise AnotyDoBlocoIndisponivel("O ANÓTY exige login: não pode ficar numa página pública.")

    from anoty_pci.embutir import anoty_para_embutir

    return anoty_para_embutir((configuracao or {}).get("aplicacao"))


def prefixo_api_anoty() -> str:
    """Prefixo da API do anoty_pci (o SW a manda sempre para a rede), ou '' sem o app."""
    if not apps.is_installed("anoty_pci"):
        return ""
    from anoty_pci.embutir import prefixo_api

    return prefixo_api()
