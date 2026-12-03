"""
paginas_pci.models
==================
Modelos do módulo de páginas reutilizável do PCI.

Hierarquia:
    Aplicacao → Pagina → PaginaSecao → BlocoConteudo → BlocoAcao
    Aplicacao → Menu → MenuItem (auto-referência para submenus)

Para usar em outro projeto Django basta adicionar 'paginas_pci' em INSTALLED_APPS
e incluir paginas_pci.urls nas rotas.
"""

import re

from django.core.exceptions import ValidationError
from django.db import models
from django.urls import reverse

from paginas_pci.permissoes import validar_codename


# Nome de um bloco `extensao` (chave em window.PaginasPCI.blocos).
NOME_EXTENSAO = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")

# Paleta de cores aceita em configuracao["cor"] (blocos card e kpi).
# O frontend mapeia cada token para variáveis CSS; também aceita hex (#RRGGBB).
PALETA_CORES = [
    "azul", "verde", "amarelo", "vermelho", "roxo", "ciano", "rosa", "laranja", "cinza",
]

_AJUDA_CSS_HOSPEDEIRA = (
    "Opcional. Classes definidas no CSS da aplicação hospedeira, aplicadas ao "
    "elemento como escape hatch. O componente não depende de nenhum framework CSS."
)


# ──────────────────────────────────────────────
# APLICAÇÃO
# ──────────────────────────────────────────────

class Aplicacao(models.Model):
    """
    Entidade raiz — representa uma aplicação do PCI.
    Cada aplicação tem suas próprias páginas, menus e tema visual.

    Exemplo:
        slug="gestaodeprodutos", nome="Gestão de Produtos"
        slug="pecuaria",        nome="Pecuária"
    """

    slug = models.CharField(
        max_length=100,
        unique=True,
        verbose_name="Slug (URL)",
        help_text="Identificador único para URLs. Ex: 'gestaodeprodutos'. Sem espaços ou acentos.",
    )
    nome = models.CharField(max_length=200, verbose_name="Nome")
    objetivo = models.TextField(
        blank=True,
        verbose_name="Objetivo",
        help_text="Descrição longa da aplicação.",
    )
    descricao_barra_titulo = models.CharField(
        max_length=200,
        verbose_name="Título da Barra do Navegador",
        help_text="Prefixo do título das páginas. Ex: 'Gestão de Produtos'.",    )
    icone = models.CharField(
        max_length=50,
        default="bi-app",
        verbose_name="Ícone Bootstrap Icons",
    )
    cor_primaria = models.CharField(
        max_length=20,
        default="#3B82F6",
        verbose_name="Cor Primária",
        help_text="Cor principal da aplicação (hex). Ex: '#3B82F6'.",
    )
    ativo = models.BooleanField(default=True, verbose_name="Ativo")

    class Meta:
        app_label = "paginas_pci"
        verbose_name = "Aplicação"
        verbose_name_plural = "Aplicações"
        ordering = ["nome"]

    def __str__(self):
        return self.nome


# ──────────────────────────────────────────────
# PÁGINA
# ──────────────────────────────────────────────

class Pagina(models.Model):
    """
    Uma página da aplicação. O slug compõe a URL: /<app_slug>/<pagina_slug>/

    Exemplo:
        aplicacao=gestaodeprodutos, slug="dashboard", titulo="Painel de Controle"
        aplicacao=gestaodeprodutos, slug="estoque",   titulo="Estoque"
    """

    aplicacao = models.ForeignKey(
        Aplicacao,
        on_delete=models.CASCADE,
        related_name="paginas",
        verbose_name="Aplicação",
    )
    slug = models.CharField(
        max_length=100,
        verbose_name="Slug (URL)",
        help_text="Identificador para a URL. Ex: 'dashboard', 'estoque'.",
    )
    titulo = models.CharField(max_length=200, verbose_name="Título")
    descricao_barra_titulo = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Título da Barra do Navegador",
        help_text="Complemento do título. Se vazio, usa o título da página.",    )
    meta_description = models.CharField(
        max_length=300,
        blank=True,
        verbose_name="Meta Description (SEO)",
    )
    icone = models.CharField(
        max_length=50,
        default="bi-file-earmark",
        verbose_name="Ícone Bootstrap Icons",
    )
    publica = models.BooleanField(
        default=False,
        verbose_name="Pública",
        help_text="Se marcado, a página pode ser acessada sem autenticação.",
    )
    MODO_CHOICES = [
        ("normal", "Normal: barra de topo e barra inferior"),
        ("foco", "Foco: seta de voltar, sem barra inferior, envio fixo no rodapé"),
        ("tela_cheia", "Tela cheia: só a seta de voltar"),
        ("impressao", "Impressão: sem casca"),
    ]
    modo = models.CharField(
        max_length=20,
        choices=MODO_CHOICES,
        default="normal",
        verbose_name="Modo",
        help_text="Como a página usa a casca. Registros e detalhes: foco.",
    )
    permissao = models.CharField(
        max_length=100,
        blank=True,
        validators=[validar_codename],
        verbose_name="Permissão",
        help_text="Codename exigido para abrir (ex.: app.view_produto, ou produto.ver com pci_auth). Vazio: basta estar logado.",
    )
    disponivel_offline = models.BooleanField(
        default=True,
        verbose_name="Disponível sem internet",
        help_text=(
            "O aparelho guarda a página para abrir sem internet. Com permissão, a casca confere no "
            "aparelho, com a última cópia das permissões de quem está logado, antes de mostrar."
        ),
    )
    ativo = models.BooleanField(default=True, verbose_name="Ativo")
    ordem = models.PositiveIntegerField(
        default=0,
        verbose_name="Ordem",
        help_text="Ordem de exibição no menu e listagens.",
    )

    class Meta:
        app_label = "paginas_pci"
        verbose_name = "Página"
        verbose_name_plural = "Páginas"
        ordering = ["aplicacao", "ordem", "titulo"]
        unique_together = ["aplicacao", "slug"]

    def __str__(self):
        return f"{self.titulo} ({self.aplicacao.slug}/{self.slug})"

    def clean(self):
        super().clean()
        if self.publica and self.permissao:
            raise ValidationError({"permissao": "Página pública não pode exigir permissão."})

    def get_absolute_url(self):
        # Usa reverse() (não uma string manual) para respeitar FORCE_SCRIPT_NAME
        # — cada serviço PCI é montado num subpath diferente atrás do Nginx,
        # e uma string hardcoded ignora esse prefixo.
        return reverse("paginas-pagina", kwargs={"app_slug": self.aplicacao.slug, "pagina_slug": self.slug})


# ──────────────────────────────────────────────
# SEÇÃO DA PÁGINA
# ──────────────────────────────────────────────

class PaginaSecao(models.Model):
    """
    Agrupa blocos de conteúdo numa seção visual.
    Controla o layout de colunas (grid CSS).

    O layout_colunas define a distribuição. Exemplos:
        "1"       → 1 coluna (full-width)
        "1-1"     → 2 colunas iguais (50/50)
        "2-1"     → 2 colunas (66/33)
        "1-1-1-1" → 4 colunas iguais (25/25/25/25)
        "abas"    → um bloco por vez, escolhido nas abas (título do bloco)
    """

    LAYOUT_CHOICES = [
        ("1", "1 coluna (full-width)"),
        ("1-1", "2 colunas iguais (50/50)"),
        ("1-1-1", "3 colunas iguais (33/33/33)"),
        ("1-1-1-1", "4 colunas iguais (25/25/25/25)"),
        ("2-1", "2 colunas (66/33)"),
        ("1-2", "2 colunas (33/66)"),
        ("abas", "Abas (um bloco por aba; o título do bloco é o da aba)"),
    ]

    pagina = models.ForeignKey(
        Pagina,
        on_delete=models.CASCADE,
        related_name="secoes",
        verbose_name="Página",
    )
    ordem = models.PositiveIntegerField(verbose_name="Ordem")
    titulo = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Título da Seção",
        help_text="Opcional. Se preenchido, aparece como cabeçalho da seção.",
    )
    subtitulo = models.CharField(
        max_length=300,
        blank=True,
        verbose_name="Subtítulo",
    )
    layout_colunas = models.CharField(
        max_length=20,
        choices=LAYOUT_CHOICES,
        default="1",
        verbose_name="Layout de Colunas",
        help_text="Define a distribuição das colunas na seção.",
    )
    css_classes = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Classes CSS extras",
        help_text=_AJUDA_CSS_HOSPEDEIRA,
    )
    visivel = models.BooleanField(default=True, verbose_name="Visível")

    class Meta:
        app_label = "paginas_pci"
        verbose_name = "Seção da Página"
        verbose_name_plural = "Seções da Página"
        ordering = ["pagina", "ordem"]
        unique_together = ["pagina", "ordem"]

    def __str__(self):
        titulo = self.titulo or f"Seção {self.ordem}"
        return f"{self.pagina.titulo} — {titulo}"

    def get_grid_template(self):
        """Converte layout_colunas para grid-template-columns CSS."""
        if self.layout_colunas == "abas":
            return "1fr"
        partes = self.layout_colunas.split("-")
        return " ".join(f"{p}fr" for p in partes)


# ──────────────────────────────────────────────
# BLOCO DE CONTEÚDO
# ──────────────────────────────────────────────

class BlocoConteudo(models.Model):
    """
    Unidade atômica de conteúdo dentro de uma seção.

    Cada bloco tem um `tipo` que define como será renderizado.
    O campo `configuracao` (JSONField) armazena dados específicos do tipo.
    O campo `datasource` referencia um data source registrado via
    @register_datasource() ou, se vazio, usa auto-datasource via `auto_model`
    na configuração.

    Tipos estáticos: texto, imagem, card, alerta, separador, html_raw
    Tipos dinâmicos: tabela, lista_cards, kpi, grafico, registro
    (registro exige datasource, sem auto-query; retorna {"titulo"?, "campos": [{"rotulo", "valor"}], "acoes"?: [{"rotulo", "url", "variante"?, "icone"?}]}).
    Tipos interativos: formulario — delega ao componente formulario_pci
    (configuracao = {"formulario_slug": "<slug>", "botao_texto": "..."}).
    Componentes: exibicao — delega ao componente exibicao_pci
    (configuracao = {"exibicao_slug": "<slug>", "editar": {"pagina": "<slug>", "campo_id": "id"}});
    anoty — delega ao componente anoty_pci (configuracao = {"aplicacao": "<aplicação dos fluxos>"}, opcional).
    extensao — desenhado pela app hospedeira: window.PaginasPCI.blocos[nome]
    (configuracao = {"nome": "<nome>", "opcoes": {...}}; ver README, "Extensões da app hospedeira").
    """

    TIPO_CHOICES = [
        # Estáticos
        ("texto", "Texto / HTML"),
        ("imagem", "Imagem"),
        ("card", "Card informativo"),
        ("alerta", "Alerta / Banner"),
        ("separador", "Separador visual"),
        ("html_raw", "HTML livre"),
        # Dados Dinâmicos
        ("tabela", "Tabela de dados"),
        ("lista_cards", "Lista de cards dinâmicos"),
        ("kpi", "KPI / Indicador numérico"),
        ("grafico", "Gráfico (Chart.js)"),
        ("registro", "Registro (detalhe de um item)"),
        # Interativos
        ("formulario", "Formulário de entrada"),
        # Componentes
        ("exibicao", "Exibição de dados (exibicao_pci)"),
        ("anoty", "Registro rápido por texto (anoty_pci)"),
        ("extensao", "Extensão da app"),
        ("aparelho", "Dados do aparelho (uso sem internet)"),
    ]

    secao = models.ForeignKey(
        PaginaSecao,
        on_delete=models.CASCADE,
        related_name="blocos",
        verbose_name="Seção",
    )
    ordem = models.PositiveIntegerField(verbose_name="Ordem")
    tipo = models.CharField(
        max_length=30,
        choices=TIPO_CHOICES,
        verbose_name="Tipo do Bloco",
    )
    titulo = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Título",
    )
    subtitulo = models.CharField(
        max_length=300,
        blank=True,
        verbose_name="Subtítulo",
    )
    configuracao = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="Configuração (JSON)",
        help_text=(
            "Dados específicos do tipo. Ex para tabela: "
            '{"auto_model": "app.Produto", "campos": ["nome","qtd"], '
            '"rotulos": ["Nome","Quantidade"], "paginacao": 20, "busca": true}. '
            'Para formulário: {"formulario_slug": "cadastro-produto", "botao_texto": "Salvar"}. '
            'Para exibição: {"exibicao_slug": "lista-produtos", "editar": {"pagina": "cadastro-produto"}}. '
            'Para ANÓTY: {"aplicacao": "gestaodeprodutos"} (opcional; vazio = todos os fluxos do usuário)'
        ),
    )
    datasource = models.CharField(
        max_length=100,
        blank=True,
        verbose_name="Data Source",
        help_text=(
            "Nome do datasource registrado via @register_datasource(). "
            "Se vazio e configuracao tiver 'auto_model', usa query automática."
        ),
    )
    css_classes = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Classes CSS extras",
        help_text=_AJUDA_CSS_HOSPEDEIRA,
    )
    visivel = models.BooleanField(default=True, verbose_name="Visível")

    class Meta:
        app_label = "paginas_pci"
        verbose_name = "Bloco de Conteúdo"
        verbose_name_plural = "Blocos de Conteúdo"
        ordering = ["secao", "ordem"]

    def __str__(self):
        return f"{self.secao} — {self.get_tipo_display()}: {self.titulo or '(sem título)'}"

    def clean(self):
        super().clean()
        if self.tipo == "formulario":
            self._validar_formulario()
        if self.tipo == "exibicao":
            self._validar_exibicao()
        if self.tipo == "anoty":
            self._validar_anoty()
        if self.tipo == "extensao":
            self._validar_extensao()

    def _validar_formulario(self):
        """O formulário apontado precisa estar disponível para quem acessa a página."""
        from paginas_pci.formularios import FormularioDoBlocoIndisponivel, formulario_do_bloco

        pagina_publica = bool(self.secao_id) and self.secao.pagina.publica
        try:
            formulario_do_bloco(self.configuracao, pagina_publica)
        except FormularioDoBlocoIndisponivel as e:
            raise ValidationError({"configuracao": str(e)})

    def _validar_exibicao(self):
        """A exibição apontada precisa estar disponível para quem acessa a página."""
        from paginas_pci.exibicoes import ExibicaoDoBlocoIndisponivel, exibicao_do_bloco

        pagina_publica = bool(self.secao_id) and self.secao.pagina.publica
        try:
            exibicao_do_bloco(self.configuracao, pagina_publica)
        except ExibicaoDoBlocoIndisponivel as e:
            raise ValidationError({"configuracao": str(e)})

    def _validar_anoty(self):
        """O ANÓTY precisa do componente instalado e de uma página com login."""
        from paginas_pci.anoty import AnotyDoBlocoIndisponivel, anoty_do_bloco

        pagina_publica = bool(self.secao_id) and self.secao.pagina.publica
        try:
            anoty_do_bloco(self.configuracao, pagina_publica)
        except AnotyDoBlocoIndisponivel as e:
            raise ValidationError({"configuracao": str(e)})

    def _validar_extensao(self):
        """`nome` da extensão (letras minúsculas, números e hífen) e `opcoes` como objeto."""
        config = self.configuracao if isinstance(self.configuracao, dict) else {}
        nome = config.get("nome")
        if not isinstance(nome, str) or not NOME_EXTENSAO.fullmatch(nome):
            raise ValidationError({"configuracao": 'Informe "nome": letras minúsculas, números e hífen (ex.: "gp-receber-qr").'})
        if not isinstance(config.get("opcoes", {}), dict):
            raise ValidationError({"configuracao": '"opcoes" precisa ser um objeto.'})

    @property
    def is_dinamico(self):
        """Retorna True se o bloco precisa buscar dados via JS (client-side)."""
        if self.tipo == "registro":
            return bool(self.datasource)
        return self.tipo in ("tabela", "lista_cards", "kpi", "grafico") and (
            self.datasource or self.configuracao.get("auto_model")
        )


# ──────────────────────────────────────────────
# AÇÕES DO BLOCO
# ──────────────────────────────────────────────

class BlocoAcao(models.Model):
    """
    Botões/links associados a um bloco.
    Ex: "Novo Registro", "Ver detalhes", "Exportar".
    """

    TIPO_ACAO_CHOICES = [
        ("link_pagina", "Navegar para página"),
        ("link_externo", "Link externo"),
        ("datasource", "Chamar datasource (POST)"),
    ]

    VARIANTE_CHOICES = [
        ("primario", "Primário (cor da aplicação)"),
        ("secundario", "Secundário (contorno)"),
        ("sucesso", "Sucesso (verde)"),
        ("perigo", "Perigo (vermelho)"),
        ("link", "Link (sem fundo)"),
    ]

    bloco = models.ForeignKey(
        BlocoConteudo,
        on_delete=models.CASCADE,
        related_name="acoes",
        verbose_name="Bloco",
    )
    rotulo = models.CharField(max_length=100, verbose_name="Rótulo")
    icone = models.CharField(
        max_length=50,
        blank=True,
        verbose_name="Ícone Bootstrap Icons",
    )
    tipo_acao = models.CharField(
        max_length=20,
        choices=TIPO_ACAO_CHOICES,
        verbose_name="Tipo da Ação",
    )
    url_destino = models.CharField(
        max_length=300,
        blank=True,
        verbose_name="URL de Destino",
        help_text=(
            "link_pagina: slug de uma página da mesma aplicação (ou uma URL). "
            "link_externo: URL completa. datasource: nome do datasource registrado."
        ),
    )
    variante = models.CharField(
        max_length=20,
        choices=VARIANTE_CHOICES,
        default="primario",
        verbose_name="Estilo do botão",
    )
    css_classes = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Classes CSS extras",
        help_text=_AJUDA_CSS_HOSPEDEIRA,
    )
    ordem = models.PositiveIntegerField(default=0, verbose_name="Ordem")

    class Meta:
        app_label = "paginas_pci"
        verbose_name = "Ação do Bloco"
        verbose_name_plural = "Ações do Bloco"
        ordering = ["bloco", "ordem"]

    def __str__(self):
        return f"{self.bloco} — {self.rotulo}"


# ──────────────────────────────────────────────
# MENU E ITENS DE MENU
# ──────────────────────────────────────────────

class Menu(models.Model):
    """
    Menu da aplicação. Renderizado como barra superior (navbar) com dropdowns.

    Cada aplicação pode ter um menu ativo. Os itens do menu podem apontar
    para páginas internas ou URLs externas. Submenus são criados via
    auto-referência no MenuItem (menu_pai).
    """

    aplicacao = models.ForeignKey(
        Aplicacao,
        on_delete=models.CASCADE,
        related_name="menus",
        verbose_name="Aplicação",
    )
    titulo = models.CharField(
        max_length=100,
        verbose_name="Título",
        help_text="Nome identificador do menu. Ex: 'Menu Principal'.",
    )
    LOCAL_CHOICES = [
        ("principal", "Principal (atalhos e \"Mais\")"),
        ("registrar", "Registrar (botão do meio)"),
    ]
    local = models.CharField(
        max_length=20,
        choices=LOCAL_CHOICES,
        default="principal",
        verbose_name="Local",
        help_text="Principal: navegação. Registrar: lista do botão \"Registrar\" no celular.",
    )
    ativo = models.BooleanField(default=True, verbose_name="Ativo")

    class Meta:
        app_label = "paginas_pci"
        verbose_name = "Menu"
        verbose_name_plural = "Menus"
        ordering = ["aplicacao", "titulo"]

    def __str__(self):
        return f"{self.titulo} ({self.aplicacao.slug})"

    def clean(self):
        super().clean()
        if self.ativo and self.aplicacao_id:
            outros = Menu.objects.filter(aplicacao_id=self.aplicacao_id, local=self.local, ativo=True).exclude(pk=self.pk)
            if outros.exists():
                raise ValidationError({"local": "Já existe um menu ativo neste local para esta aplicação."})


def validar_url_do_item(valor: str) -> None:
    """Aceita vazio, caminho local ("/x/", nunca "//host") ou http(s)://. Recusa javascript:, mailto: etc."""
    if not valor:
        return
    if valor.startswith("/") and not valor.startswith("//"):
        return
    if valor.lower().startswith(("http://", "https://")):
        return
    raise ValidationError("Use /caminho/ ou um endereço http(s)://.")


class MenuItem(models.Model):
    """
    Item individual de um menu.
    Suporta 2 níveis: itens de topo e sub-itens (dropdowns).

    Se `pagina` for preenchido, a URL é gerada automaticamente.
    Se `url_externa` for preenchido, abre em nova aba.
    Se ambos estiverem vazios, o item funciona como título de dropdown (sem link).
    """

    menu = models.ForeignKey(
        Menu,
        on_delete=models.CASCADE,
        related_name="itens",
        verbose_name="Menu",
    )
    menu_pai = models.ForeignKey(
        "self",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="sub_itens",
        verbose_name="Item Pai (dropdown)",
        help_text="Se preenchido, este item aparece como sub-item do pai.",
    )
    pagina = models.ForeignKey(
        Pagina,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        verbose_name="Página vinculada",
    )
    titulo = models.CharField(max_length=100, verbose_name="Título")
    icone = models.CharField(
        max_length=50,
        blank=True,
        verbose_name="Ícone Bootstrap Icons",
    )
    url_externa = models.CharField(
        max_length=300,
        blank=True,
        validators=[validar_url_do_item],
        verbose_name="URL",
        help_text="http(s)://… abre em nova aba; /caminho/ abre na mesma aba. Tem prioridade sobre a página.",
    )
    permissao = models.CharField(
        max_length=100,
        blank=True,
        validators=[validar_codename],
        verbose_name="Permissão",
        help_text=(
            "Para item com URL, ou com página sem permissão (página que abre offline). "
            "Item com página que tem permissão usa a dela."
        ),
    )
    fixo_celular = models.BooleanField(
        default=False,
        verbose_name="Atalho no celular",
        help_text="Até 4 itens de topo com link. Sem nenhum marcado, a barra usa os 4 primeiros.",
    )
    ordem = models.PositiveIntegerField(default=0, verbose_name="Ordem")
    ativo = models.BooleanField(default=True, verbose_name="Ativo")

    MAX_ATALHOS = 4

    class Meta:
        app_label = "paginas_pci"
        verbose_name = "Item de Menu"
        verbose_name_plural = "Itens de Menu"
        ordering = ["menu", "ordem"]

    def __str__(self):
        pai = f" (sub-item de {self.menu_pai.titulo})" if self.menu_pai else ""
        return f"{self.titulo}{pai}"

    def clean(self):
        super().clean()
        # Página sem permissão (ex.: precisa abrir offline) pode ter a permissão no item.
        if self.permissao and self.pagina_id and self.pagina.permissao:
            raise ValidationError({"permissao": "Item com página usa a permissão da página; deixe vazio."})
        if not self.fixo_celular:
            return
        if self.menu_pai_id:
            raise ValidationError({"fixo_celular": "Só itens de topo podem ser atalho do celular."})
        if not (self.pagina_id or self.url_externa):
            raise ValidationError({"fixo_celular": "O atalho precisa de uma página ou URL."})
        fixos = MenuItem.objects.filter(menu_id=self.menu_id, menu_pai__isnull=True, fixo_celular=True).exclude(pk=self.pk)
        if fixos.count() >= self.MAX_ATALHOS:
            raise ValidationError({"fixo_celular": f"No máximo {self.MAX_ATALHOS} atalhos por menu."})

    def get_url(self):
        """Retorna a URL do item — externa, página interna, ou '#'."""
        if self.url_externa:
            return self.url_externa
        if self.pagina:
            return self.pagina.get_absolute_url()
        return "#"

    @property
    def is_externo(self):
        return self.url_externa.lower().startswith(("http://", "https://"))

    @property
    def tem_sub_itens(self):
        return self.sub_itens.filter(ativo=True).exists()
