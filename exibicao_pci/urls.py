"""
exibicao_pci.urls
==================
Inclua no projeto hospedeiro via:
    path("", include("exibicao_pci.urls"))
"""

from django.urls import path

from exibicao_pci.views import api_exibicao_dados, api_exibicao_exportar

urlpatterns = [
    # A renderização é pelo bloco "exibicao" do paginas_pci (schema embutido na página).
    path("api/exibicoes/<slug:slug>/dados/", api_exibicao_dados, name="exibicao-dados"),
    path("api/exibicoes/<slug:slug>/exportar/", api_exibicao_exportar, name="exibicao-exportar"),
]
