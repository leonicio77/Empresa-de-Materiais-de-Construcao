"""
paginas_pci.dono
================
Cookie `pci_dono`: quem é o dono dos dados que o frontend guarda no
aparelho (localStorage). O frontend o lê ao abrir a página — inclusive
offline, com o HTML servido pelo Service Worker — e apaga os dados salvos
quando o dono mudou. O valor é opaco (HMAC do pk); "" / ausente = anônimo.

O shell (pagina_view) grava o cookie. Para que o logout e o login feitos
fora das páginas também o atualizem, instale o middleware depois do
AuthenticationMiddleware:

    MIDDLEWARE = [
        ...
        "django.contrib.auth.middleware.AuthenticationMiddleware",
        "paginas_pci.dono.DonoDoCacheMiddleware",
        ...
    ]
"""

from django.conf import settings
from django.core.checks import Warning, register
from django.utils.crypto import salted_hmac

COOKIE_DONO = "pci_dono"
MIDDLEWARE_DONO = "paginas_pci.dono.DonoDoCacheMiddleware"


def dono_do_cache(request) -> str:
    """Identificador opaco do usuário (não expõe o pk). "" = anônimo."""
    usuario = getattr(request, "user", None)
    if usuario is None or not usuario.is_authenticated:
        return ""
    return salted_hmac("paginas_pci.dono_do_cache", str(usuario.pk)).hexdigest()[:16]


def gravar_cookie_dono(request, response) -> None:
    """Põe o cookie em dia com o usuário de `request`, se mudou."""
    dono = dono_do_cache(request)
    if request.COOKIES.get(COOKIE_DONO, "") == dono:
        return
    if not dono:
        response.delete_cookie(COOKIE_DONO, path=settings.SESSION_COOKIE_PATH, domain=settings.SESSION_COOKIE_DOMAIN)
        return
    # Legível pelo JS (é o objetivo) e sem expirar antes da sessão.
    response.set_cookie(
        COOKIE_DONO, dono,
        max_age=settings.SESSION_COOKIE_AGE,
        path=settings.SESSION_COOKIE_PATH,
        domain=settings.SESSION_COOKIE_DOMAIN,
        secure=settings.SESSION_COOKIE_SECURE,
        httponly=False,
        samesite="Lax",
    )


class DonoDoCacheMiddleware:
    """
    Atualiza o cookie `pci_dono` em toda resposta: o logout (que troca
    request.user por AnonymousUser) o apaga, o login o regrava. Sem ele,
    só as páginas do paginas_pci atualizam o cookie.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        gravar_cookie_dono(request, response)
        return response


@register()
def checar_middleware(app_configs, **kwargs):
    if MIDDLEWARE_DONO in getattr(settings, "MIDDLEWARE", []):
        return []
    return [Warning(
        "Sem o DonoDoCacheMiddleware, o logout não apaga os dados salvos no aparelho: "
        "aberta offline, a página pode mostrar os dados do último usuário.",
        hint=f'Adicione "{MIDDLEWARE_DONO}" ao MIDDLEWARE, depois do AuthenticationMiddleware.',
        id="paginas_pci.W001",
    )]
