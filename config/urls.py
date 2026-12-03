from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin/", admin.site.urls),
    path("contas/", include("django.contrib.auth.urls")),
    path("", include("app.urls")),
    path("admin/", admin.site.urls),
    path("contas/", include("django.contrib.auth.urls")),
    path("", include("app.urls")),
    path("", include("formulario_pci.urls")),
    path("", include("exibicao_pci.urls")),
    path("", include("paginas_pci.urls")),
]
