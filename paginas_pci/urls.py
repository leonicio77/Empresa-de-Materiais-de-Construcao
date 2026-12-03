"""
paginas_pci.urls
=================
Inclua no projeto hospedeiro via:
    path("", include("paginas_pci.urls"))
"""

from django.urls import path
from paginas_pci.views import (
    api_bloco_acao,
    api_bloco_dados,
    api_csrf,
    api_eu,
    api_menu,
    api_pagina_detalhe,
    api_paginas_list,
    api_preparar,
    api_sw_indice,
    api_sw_manifest,
    pagina_view,
    service_worker_view,
)

urlpatterns = [
    # ── API REST ──
    # Antes de <slug:app_slug>/, que também casaria "sw-manifest", "csrf", "eu" e "preparar".
    path("api/paginas/sw-manifest/", api_sw_indice, name="paginas-sw-indice"),
    path("api/paginas/csrf/", api_csrf, name="paginas-csrf"),
    path("api/paginas/eu/", api_eu, name="paginas-eu"),
    path("api/paginas/preparar/", api_preparar, name="paginas-preparar"),
    path("api/paginas/<slug:app_slug>/", api_paginas_list, name="paginas-list"),
    path("api/paginas/<slug:app_slug>/menu/", api_menu, name="paginas-menu"),
    path(
        "api/paginas/<slug:app_slug>/paginas/<slug:pagina_slug>/",
        api_pagina_detalhe,
        name="paginas-pagina-detalhe",
    ),
    path("api/paginas/dados/<int:bloco_id>/", api_bloco_dados, name="paginas-bloco-dados"),
    path("api/paginas/acao/<int:bloco_id>/", api_bloco_acao, name="paginas-bloco-acao"),
    path("api/paginas/sw-manifest/<slug:app_slug>/", api_sw_manifest, name="paginas-sw-manifest"),

    # ── Service Worker: plugin (importScripts) ou autônomo (?autonomo=1) ──
    path("paginas-pci-sw.js", service_worker_view, name="paginas-sw"),

    # ── Shell da página (deve ficar por último — slug genérico) ──
    path("<slug:app_slug>/<slug:pagina_slug>/", pagina_view, name="paginas-pagina"),
]
