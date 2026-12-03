"""
formulario_pci.urls
=====================
Inclua no projeto hospedeiro via:
    path("", include("formulario_pci.urls"))
"""

from django.urls import path

from formulario_pci.views import api_formulario_opcoes, api_formulario_registro, api_formulario_submit

urlpatterns = [
    # Envio e opções de FK/M2M: a renderização é sempre pelo bloco "formulario" do paginas_pci.
    path("api/formularios/<slug:slug>/submit/", api_formulario_submit, name="formulario-submit"),
    path("api/formularios/<slug:slug>/opcoes/<str:campo>/", api_formulario_opcoes, name="formulario-opcoes"),
    path("api/formularios/<slug:slug>/registro/<str:pk>/", api_formulario_registro, name="formulario-registro"),
]
