"""
exibicao_pci.admin
===================
Configuração do Django Admin — 1 nível de inline (ExibicaoColuna em
Exibicao), sem necessidade de django-nested-admin.
"""

from django.contrib import admin

from exibicao_pci.models import Exibicao, ExibicaoColuna


class ExibicaoColunaInline(admin.TabularInline):
    model = ExibicaoColuna
    extra = 0
    fields = ["ordem", "nome", "tipo", "label", "visivel", "ordenavel", "buscavel", "filtravel", "totalizar", "config"]


@admin.register(Exibicao)
class ExibicaoAdmin(admin.ModelAdmin):
    list_display = ["nome", "slug", "auto_model", "paginacao", "publica", "permissao", "permite_exportar", "ativo"]
    list_filter = ["ativo", "publica", "permite_exportar"]
    search_fields = ["nome", "slug", "auto_model"]
    prepopulated_fields = {"slug": ("nome",)}
    fields = [
        ("nome", "slug"),
        "descricao",
        "auto_model",
        "campos_auto",
        "colunas_calculadas",
        ("ordenar_por", "paginacao"),
        "offline_limite",
        "filtros",
        ("busca", "busca_qrcode", "permite_exportar", "publica", "ativo"),
        "permissao",
    ]
    inlines = [ExibicaoColunaInline]
