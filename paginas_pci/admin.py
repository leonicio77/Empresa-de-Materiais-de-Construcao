"""
paginas_pci.admin
=================
Configuração do Django Admin com inlines aninhados via django-nested-admin.

Estrutura:
    AplicacaoAdmin
    PaginaAdmin → PaginaSecaoInline → BlocoConteudoInline → BlocoAcaoInline
    MenuAdmin → MenuItemInline
"""

try:
    import nested_admin

    # ── Com django-nested-admin (inlines aninhados) ──

    from django.contrib import admin
    from paginas_pci.models import (
        Aplicacao,
        Pagina,
        PaginaSecao,
        BlocoConteudo,
        BlocoAcao,
        Menu,
        MenuItem,
    )

    class BlocoAcaoInline(nested_admin.NestedTabularInline):
        model = BlocoAcao
        extra = 0
        fields = ["ordem", "rotulo", "icone", "tipo_acao", "url_destino", "variante", "css_classes"]

    class BlocoConteudoInline(nested_admin.NestedStackedInline):
        model = BlocoConteudo
        extra = 0
        inlines = [BlocoAcaoInline]
        fields = [
            ("ordem", "tipo", "visivel"),
            ("titulo", "subtitulo"),
            "configuracao",
            "datasource",
            "css_classes",
        ]

    class PaginaSecaoInline(nested_admin.NestedStackedInline):
        model = PaginaSecao
        extra = 0
        inlines = [BlocoConteudoInline]
        fields = [
            ("ordem", "layout_colunas", "visivel"),
            ("titulo", "subtitulo"),
            "css_classes",
        ]

    @admin.register(Aplicacao)
    class AplicacaoAdmin(admin.ModelAdmin):
        list_display = ["nome", "slug", "cor_primaria", "ativo"]
        list_filter = ["ativo"]
        search_fields = ["nome", "slug"]
        prepopulated_fields = {"slug": ("nome",)}

    @admin.register(Pagina)
    class PaginaAdmin(nested_admin.NestedModelAdmin):
        list_display = ["titulo", "aplicacao", "slug", "modo", "permissao", "publica", "disponivel_offline", "ordem", "ativo"]
        list_filter = ["aplicacao", "ativo", "publica", "disponivel_offline", "modo"]
        search_fields = ["titulo", "slug"]
        prepopulated_fields = {"slug": ("titulo",)}
        inlines = [PaginaSecaoInline]

    class MenuItemInline(nested_admin.NestedTabularInline):
        model = MenuItem
        extra = 0
        fk_name = "menu"
        fields = ["ordem", "titulo", "icone", "pagina", "url_externa", "permissao", "fixo_celular", "menu_pai", "ativo"]

    @admin.register(Menu)
    class MenuAdmin(nested_admin.NestedModelAdmin):
        list_display = ["titulo", "aplicacao", "local", "ativo"]
        list_filter = ["aplicacao", "local", "ativo"]
        inlines = [MenuItemInline]

except ImportError:
    # ── Fallback sem django-nested-admin (inlines simples, 1 nível) ──

    from django.contrib import admin
    from paginas_pci.models import (
        Aplicacao,
        Pagina,
        PaginaSecao,
        BlocoConteudo,
        BlocoAcao,
        Menu,
        MenuItem,
    )

    @admin.register(Aplicacao)
    class AplicacaoAdmin(admin.ModelAdmin):
        list_display = ["nome", "slug", "cor_primaria", "ativo"]
        list_filter = ["ativo"]
        search_fields = ["nome", "slug"]
        prepopulated_fields = {"slug": ("nome",)}

    class PaginaSecaoInline(admin.TabularInline):
        model = PaginaSecao
        extra = 1
        fields = ["ordem", "titulo", "layout_colunas", "visivel", "css_classes"]

    @admin.register(Pagina)
    class PaginaAdmin(admin.ModelAdmin):
        list_display = ["titulo", "aplicacao", "slug", "modo", "permissao", "publica", "disponivel_offline", "ordem", "ativo"]
        list_filter = ["aplicacao", "ativo", "publica", "disponivel_offline", "modo"]
        search_fields = ["titulo", "slug"]
        prepopulated_fields = {"slug": ("titulo",)}
        inlines = [PaginaSecaoInline]

    class BlocoConteudoInline(admin.StackedInline):
        model = BlocoConteudo
        extra = 1
        fields = [
            ("ordem", "tipo", "visivel"),
            ("titulo", "subtitulo"),
            "configuracao",
            "datasource",
            "css_classes",
        ]

    @admin.register(PaginaSecao)
    class PaginaSecaoAdmin(admin.ModelAdmin):
        list_display = ["__str__", "pagina", "ordem", "layout_colunas", "visivel"]
        list_filter = ["pagina__aplicacao", "visivel"]
        inlines = [BlocoConteudoInline]

    class BlocoAcaoInline(admin.TabularInline):
        model = BlocoAcao
        extra = 0
        fields = ["ordem", "rotulo", "icone", "tipo_acao", "url_destino", "variante", "css_classes"]

    @admin.register(BlocoConteudo)
    class BlocoConteudoAdmin(admin.ModelAdmin):
        list_display = ["__str__", "tipo", "datasource", "visivel"]
        list_filter = ["tipo", "secao__pagina__aplicacao"]
        inlines = [BlocoAcaoInline]

    class MenuItemInline(admin.TabularInline):
        model = MenuItem
        extra = 1
        fk_name = "menu"
        fields = ["ordem", "titulo", "icone", "pagina", "url_externa", "permissao", "fixo_celular", "menu_pai", "ativo"]

    @admin.register(Menu)
    class MenuAdmin(admin.ModelAdmin):
        list_display = ["titulo", "aplicacao", "local", "ativo"]
        list_filter = ["aplicacao", "local", "ativo"]
        inlines = [MenuItemInline]
