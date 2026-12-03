"""
exibicao_pci.models
====================
Modelos do componente de exibição de dados reutilizável do PCI.

Exibicao → ExibicaoColuna: overrides opcionais sobre a introspecção
automática do model apontado por `auto_model` (mesma ideia de
Formulario → FormularioCampo no formulario_pci).

Para usar em outro projeto Django basta adicionar 'exibicao_pci' em
INSTALLED_APPS e incluir exibicao_pci.urls nas rotas.
"""

from django.core.exceptions import NON_FIELD_ERRORS, FieldError, ValidationError
from django.db import models

from exibicao_pci.permissoes import validar_codename

# Formatadores que o front-end (@pci/exibicao-dados) já sabe aplicar — ver
# formatadorRegistry em exibicao_pci/frontend/src/registry/formatadorRegistry.ts
TIPO_CHOICES = [
    ("texto", "Texto"),
    ("numero", "Número"),
    ("decimal", "Decimal"),
    ("moeda", "Moeda (R$)"),
    ("data", "Data"),
    ("datahora", "Data e hora"),
    ("booleano", "Sim / Não"),
    ("escolha", "Escolha (choices)"),
    ("relacao", "Relação (FK)"),
    ("email", "E-mail"),
    ("telefone", "Telefone"),
    ("cpf", "CPF"),
    ("cnpj", "CNPJ"),
]

TOTALIZAR_CHOICES = [
    ("", "Nenhum"),
    ("soma", "Soma"),
    ("media", "Média"),
    ("min", "Mínimo"),
    ("max", "Máximo"),
    ("contagem", "Contagem"),
]


class Exibicao(models.Model):
    """
    Entidade raiz de uma exibição — uma tabela de dados de um model Django
    (auto_model). É exibida por um bloco "exibicao" do paginas_pci (que
    embute o schema na página); aqui ficam o schema e a consulta.

    Exemplo:
        slug="lista-produtos", auto_model="estoque.Produto"
    """

    slug = models.SlugField(
        max_length=100,
        unique=True,
        verbose_name="Slug (URL)",
        help_text="Identificador único para URLs. Ex: 'lista-produtos'.",
    )
    nome = models.CharField(max_length=200, verbose_name="Nome")
    descricao = models.TextField(blank=True, verbose_name="Descrição")
    auto_model = models.CharField(
        max_length=200,
        verbose_name="Model Django (auto_model)",
        help_text="Formato 'app_label.ModelName'. Ex: 'estoque.Produto'.",
    )
    campos_auto = models.JSONField(
        default=list,
        blank=True,
        verbose_name="Colunas (auto)",
        help_text=(
            "Lista opcional de campos a exibir, na ordem. Aceita caminhos por FK "
            "('fornecedor__nome'). Vazio = todos os campos do model (exceto a pk)."
        ),
    )
    colunas_calculadas = models.JSONField(
        default=list,
        blank=True,
        verbose_name="Colunas calculadas",
        help_text=(
            "Operação entre dois campos numéricos, feita no banco; entram depois das colunas auto. "
            'Ex: [{"nome": "valor_total", "label": "Valor total", "operacao": "multiplicar", '
            '"campos": ["quantidade", "produto__preco"], "casas": 2}]. '
            "Operações: somar, subtrair, multiplicar, dividir. Ordenam e totalizam; sem busca e sem filtro."
        ),
    )
    ordenar_por = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Ordenação padrão",
        help_text="Nome de uma coluna ordenável, com '-' para decrescente. Ex: '-criado_em'. Vazio = pk.",
    )
    paginacao = models.PositiveIntegerField(
        default=25,
        verbose_name="Linhas por página",
        help_text="Limitado por settings.EXIBICAO_PCI_MAX_PAGINACAO (padrão 200).",
    )
    busca = models.BooleanField(
        default=True,
        verbose_name="Busca",
        help_text="Mostra a caixa de busca (icontains nas colunas buscáveis).",
    )
    busca_qrcode = models.BooleanField(
        default=False,
        verbose_name="Busca por QR Code",
        help_text="Com a busca ligada: botão que lê um QR Code e usa o texto lido como busca.",
    )
    offline_limite = models.PositiveIntegerField(
        null=True,
        blank=True,
        verbose_name="Registros sem internet",
        help_text=(
            "Quantos registros o aparelho baixa para usar sem internet, na ordenação padrão "
            "(ex.: 50 com '-data' = os 50 mais recentes). Vazio = todos, até "
            "settings.EXIBICAO_PCI_MAX_OFFLINE (padrão 2000). 0 = não baixa."
        ),
    )
    filtros = models.JSONField(
        default=list,
        blank=True,
        verbose_name="Filtros fixos",
        help_text='Aplicados sempre, só no servidor. Ex: [{"campo": "ativo", "valor": true}].',
    )
    permite_exportar = models.BooleanField(
        default=False,
        verbose_name="Permite exportar (CSV)",
        help_text="Mostra o botão de exportação, com a busca e os filtros aplicados.",
    )
    publica = models.BooleanField(
        default=False,
        verbose_name="Pública",
        help_text="Se marcado, os dados ficam acessíveis sem autenticação.",
    )
    permissao = models.CharField(
        max_length=100,
        blank=True,
        validators=[validar_codename],
        verbose_name="Permissão",
        help_text="Codename exigido para ver os dados (ex.: app.view_produto, ou produto.ver com pci_auth). Vazio: basta estar logado.",
    )
    ativo = models.BooleanField(default=True, verbose_name="Ativo")

    class Meta:
        app_label = "exibicao_pci"
        verbose_name = "Exibição"
        verbose_name_plural = "Exibições"
        ordering = ["nome"]

    def __str__(self):
        return f"{self.nome} ({self.slug})"

    def clean(self):
        super().clean()
        if self.publica and self.permissao:
            raise ValidationError({"permissao": "Exibição pública não pode exigir permissão."})
        from exibicao_pci import auto_schema, schema

        if self.paginacao < 1:
            raise ValidationError({"paginacao": "Precisa ser pelo menos 1."})
        if not isinstance(self.campos_auto, list) or not all(isinstance(c, str) for c in self.campos_auto):
            raise ValidationError({"campos_auto": "Use uma lista de nomes de campo."})
        if not isinstance(self.filtros, list) or not all(isinstance(f, dict) and f.get("campo") for f in self.filtros):
            raise ValidationError({"filtros": 'Use uma lista como [{"campo": "ativo", "valor": true}].'})

        try:
            Model = auto_schema.resolver_model(self.auto_model)
        except (ValueError, PermissionError) as e:
            raise ValidationError({"auto_model": str(e)})
        try:
            base = auto_schema.gerar_colunas_automaticas(Model, self.campos_auto or None)
        except (ValueError, PermissionError) as e:
            raise ValidationError({"campos_auto": str(e)})
        try:
            auto_schema.validar_calculadas(Model, self.colunas_calculadas, [c["name"] for c in base])
        except (ValueError, PermissionError) as e:
            raise ValidationError({"colunas_calculadas": str(e)})
        for filtro in self.filtros:
            try:
                Model._default_manager.filter(**{filtro["campo"]: filtro.get("valor")})
            except (FieldError, ValidationError, ValueError, TypeError) as e:
                raise ValidationError({"filtros": f"Filtro '{filtro['campo']}' inválido: {e}"})
        if self.pk is None:
            return
        try:
            schema.validar_ordenacao(self, schema.colunas_efetivas(self))
        except schema.ErroColuna as e:
            raise ValidationError({"ordenar_por" if e.atributo == "ordenar_por" else NON_FIELD_ERRORS: str(e)})


class ExibicaoColuna(models.Model):
    """
    Override opcional sobre uma coluna já incluída pela introspecção de
    Exibicao.auto_model (+ campos_auto). Não cria colunas novas — só
    ajusta formato, rótulo, ordem, visibilidade e capacidades.

    Exemplo:
        exibicao=<lista-produtos>, nome="preco", tipo="moeda", totalizar="soma"
    """

    exibicao = models.ForeignKey(
        Exibicao,
        on_delete=models.CASCADE,
        related_name="colunas",
        verbose_name="Exibição",
    )
    nome = models.CharField(
        max_length=200,
        verbose_name="Nome da coluna",
        help_text="Deve bater com um campo do auto_model, um caminho de campos_auto ou o nome de uma coluna calculada.",
    )
    tipo = models.CharField(
        max_length=20,
        choices=TIPO_CHOICES,
        blank=True,
        verbose_name="Formato (override)",
        help_text="Em branco = usa o formato inferido pela introspecção.",
    )
    label = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Rótulo (override)",
        help_text="Em branco = usa o verbose_name do campo.",
    )
    ordem = models.PositiveIntegerField(default=0, verbose_name="Ordem")
    visivel = models.BooleanField(
        default=True,
        verbose_name="Visível",
        help_text="Desmarcado remove a coluna da exibição.",
    )
    ordenavel = models.BooleanField(
        null=True, blank=True, default=None, verbose_name="Ordenável",
        help_text="Em branco = padrão do tipo (relações não ordenam).",
    )
    buscavel = models.BooleanField(
        null=True, blank=True, default=None, verbose_name="Buscável",
        help_text="Em branco = padrão (campos de texto). Só campos de texto podem ser buscáveis.",
    )
    filtravel = models.BooleanField(
        default=False, verbose_name="Filtrável",
        help_text="Mostra um filtro da coluna (texto, intervalo de número/data, sim/não ou escolha).",
    )
    totalizar = models.CharField(
        max_length=10,
        choices=TOTALIZAR_CHOICES,
        blank=True,
        verbose_name="Totalizar",
        help_text="Agregação no rodapé, sobre todos os registros filtrados.",
    )
    config = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="Config (JSON)",
        help_text=(
            "Repassado ao formatador do front-end. "
            'Ex: {"casas": 2}, {"prefixo": "R$ "}, {"sufixo": " kg"}, {"largura": "8rem"}.'
        ),
    )

    class Meta:
        app_label = "exibicao_pci"
        verbose_name = "Coluna da Exibição"
        verbose_name_plural = "Colunas da Exibição"
        ordering = ["exibicao", "ordem"]
        unique_together = ["exibicao", "nome"]

    def __str__(self):
        return f"{self.exibicao.slug} — {self.nome}"

    def clean(self):
        super().clean()
        if not isinstance(self.config, dict):
            raise ValidationError({"config": "Use um objeto JSON."})
        exibicao = getattr(self, "exibicao", None)
        if exibicao is None:
            return
        from exibicao_pci import schema

        try:
            colunas = schema.colunas_efetivas(exibicao, substituir=self)
            schema.validar_ordenacao(exibicao, colunas)
        except schema.ErroColuna as e:
            if e.campo == self.nome and e.atributo != "ordenar_por":
                raise ValidationError({e.atributo: e.mensagem})
            raise ValidationError({NON_FIELD_ERRORS: str(e)})
        except (ValueError, PermissionError):
            return  # auto_model ou campos_auto inválidos: validados na Exibicao
