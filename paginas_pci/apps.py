from django.apps import AppConfig


class PaginasPciConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "paginas_pci"
    verbose_name = "Módulo de Páginas PCI"

    def ready(self):
        from paginas_pci import dono  # noqa: F401 — registra o system check do DonoDoCacheMiddleware
