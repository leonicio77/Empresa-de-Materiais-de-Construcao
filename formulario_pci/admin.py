"""
formulario_pci.admin
======================
Configuração do Django Admin — 1 nível de inline (FormularioEtapa,
FormularioCampo e FormularioInline em Formulario; FormularioInlineCampo na
tela do FormularioInline), sem necessidade de django-nested-admin.
"""

from django.contrib import admin

from formulario_pci.models import (
    EnvioProcessado,
    Formulario,
    FormularioCampo,
    FormularioEtapa,
    FormularioInline,
    FormularioInlineCampo,
)


class FormularioEtapaInline(admin.TabularInline):
    model = FormularioEtapa
    extra = 0
    fields = ["ordem", "titulo"]


class FormularioCampoInline(admin.TabularInline):
    model = FormularioCampo
    extra = 0
    fields = ["ordem", "nome", "tipo", "label", "obrigatorio", "visivel", "somente_leitura", "etapa", "mostrar_se", "formula"]


class FormularioInlineInline(admin.TabularInline):
    model = FormularioInline
    extra = 0
    fields = ["ordem", "relacao", "label", "campos_auto", "min_linhas", "max_linhas", "linhas_fixas", "etapa"]
    show_change_link = True  # os campos da linha ficam na tela do inline


class FormularioInlineCampoInline(admin.TabularInline):
    model = FormularioInlineCampo
    extra = 0
    fields = ["ordem", "nome", "tipo", "label", "obrigatorio", "visivel", "somente_leitura", "mostrar_se", "formula", "config"]


@admin.register(Formulario)
class FormularioAdmin(admin.ModelAdmin):
    list_display = ["nome", "slug", "auto_model", "handler", "publica", "permissao", "permite_edicao", "permite_criacao", "ativo"]
    list_filter = ["ativo", "publica", "permite_edicao", "permite_criacao"]
    search_fields = ["nome", "slug", "auto_model"]
    prepopulated_fields = {"slug": ("nome",)}
    inlines = [FormularioEtapaInline, FormularioCampoInline, FormularioInlineInline]


@admin.register(FormularioInline)
class FormularioInlineAdmin(admin.ModelAdmin):
    """Campos das linhas de um inline (o Admin não aninha inline dentro de inline)."""

    list_display = ["formulario", "relacao", "label"]
    list_filter = ["formulario"]
    inlines = [FormularioInlineCampoInline]


@admin.register(EnvioProcessado)
class EnvioProcessadoAdmin(admin.ModelAdmin):
    """Só consulta: os registros são criados pelo submit e apagados pelo comando de limpeza."""

    list_display = ["chave", "formulario", "usuario", "status", "criado_em"]
    list_filter = ["formulario", "status"]
    search_fields = ["chave"]
    readonly_fields = ["chave", "formulario", "usuario", "status", "resposta", "criado_em"]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
