"""
formulario_pci.models
======================
Modelos do app de formulário dinâmico reutilizável do PCI.

Formulario → FormularioCampo / FormularioEtapa / FormularioInline (→ FormularioInlineCampo):
overrides opcionais sobre a introspecção automática do model apontado por
`auto_model` e dos models das linhas.

Para usar em outro projeto Django basta adicionar 'formulario_pci' em
INSTALLED_APPS e incluir formulario_pci.urls nas rotas.
"""

from django.conf import settings
from django.core.exceptions import NON_FIELD_ERRORS, ValidationError
from django.db import models

from formulario_pci.permissoes import validar_codename

# Tipos de campo que o front-end (@pci/formulario-dinamico) já sabe
# renderizar — ver fieldRegistry em
# formulario_pci/frontend/src/registry/fieldRegistry.ts
TIPO_CHOICES = [
    ("text", "Texto"),
    ("textarea", "Texto longo"),
    ("number", "Número"),
    ("checkbox", "Booleano"),
    ("data", "Data"),
    ("email", "E-mail"),
    ("telefone", "Telefone"),
    ("cpf", "CPF"),
    ("cnpj", "CNPJ"),
    ("preco", "Preço"),
    ("peso", "Peso"),
    ("picker", "Seleção (FK / choices)"),
    ("multi", "Seleção múltipla (M2M)"),
    ("qrcode", "QR Code"),
    ("arquivo", "Arquivo (só com internet)"),
]


def _validar_etapa(objeto) -> None:
    """A etapa escolhida precisa ser do mesmo formulário."""
    if objeto.etapa_id and objeto.etapa.formulario_id != objeto.formulario_id:
        raise ValidationError({"etapa": "A etapa é de outro formulário."})


class Formulario(models.Model):
    """
    Entidade raiz de um formulário — aponta para um model Django
    (auto_model). É exibido só por um bloco "formulario" do paginas_pci
    (que embute o schema na página); aqui ficam o schema e o submit.

    Exemplo:
        slug="cadastro-produto", auto_model="estoque.Produto"
    """

    slug = models.CharField(
        max_length=100,
        unique=True,
        verbose_name="Slug (URL)",
        help_text="Identificador único para URLs. Ex: 'cadastro-produto'.",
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
        verbose_name="Campos incluídos (auto)",
        help_text=(
            "Lista opcional de nomes de campo do model a incluir no schema. "
            "Vazio = todos os campos elegíveis do model."
        ),
    )
    handler = models.CharField(
        max_length=100,
        blank=True,
        verbose_name="Handler de submit",
        help_text=(
            "Nome de um handler registrado via "
            "formulario_pci.registry.register_form_handler(). "
            "Vazio = submit automático (salva direto no auto_model)."
        ),
    )
    publica = models.BooleanField(
        default=False,
        verbose_name="Pública",
        help_text="Se marcado, schema e submit ficam acessíveis sem autenticação.",
    )
    permissao = models.CharField(
        max_length=100,
        blank=True,
        validators=[validar_codename],
        verbose_name="Permissão",
        help_text="Codename exigido para enviar e editar (ex.: app.add_produto, ou produto.criar com pci_auth). Vazio: basta estar logado.",
    )
    permite_edicao = models.BooleanField(
        default=False,
        verbose_name="Permite edição",
        help_text=(
            "Abre registros existentes pelo link 'Editar' (?id=) e salva com PUT. "
            "Exige login. Sem @register_edit_filter, todos os registros do model são editáveis."
        ),
    )
    permite_criacao = models.BooleanField(
        default=True,
        verbose_name="Permite criação",
        help_text=(
            "Desmarcado: o formulário só edita registros existentes (precisa de 'Permite edição'). "
            "Sem ?id= na página, mostra um aviso em vez do formulário vazio, e o envio de criação é recusado."
        ),
    )
    ativo = models.BooleanField(default=True, verbose_name="Ativo")

    class Meta:
        app_label = "formulario_pci"
        verbose_name = "Formulário"
        verbose_name_plural = "Formulários"
        ordering = ["nome"]

    def __str__(self):
        return f"{self.nome} ({self.slug})"

    def clean(self):
        super().clean()
        if self.publica and self.permissao:
            raise ValidationError({"permissao": "Formulário público não pode exigir permissão."})
        if not self.permite_criacao and not self.permite_edicao:
            raise ValidationError({"permite_criacao": "Um formulário sem criação precisa permitir edição."})
        if self.permite_edicao and self.handler:
            from formulario_pci import registry

            if not registry.tem_handler_de_edicao(self.handler):
                raise ValidationError({
                    "permite_edicao": (
                        f"O handler '{self.handler}' não tem um @register_edit_handler com o mesmo nome: "
                        "a edição não teria como gravar."
                    ),
                })


class OverrideDeCampo(models.Model):
    """
    Ajustes comuns de um campo vindo da introspecção (mestre ou linha de inline):
    tipo, label, obrigatoriedade, ordem, visibilidade e as regras de
    condição e cálculo (formulario_pci.regras).
    """

    tipo = models.CharField(
        max_length=20,
        choices=TIPO_CHOICES,
        blank=True,
        verbose_name="Tipo (override)",
        help_text="Em branco = usa o tipo inferido pela introspecção.",
    )
    label = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="Label (override)",
        help_text="Em branco = usa o verbose_name do campo no model.",
    )
    obrigatorio = models.BooleanField(
        null=True,
        blank=True,
        default=None,
        verbose_name="Obrigatório (override)",
        help_text="Em branco (nulo) = usa 'not field.blank' do model.",
    )
    ordem = models.PositiveIntegerField(default=0, verbose_name="Ordem")
    visivel = models.BooleanField(
        default=True,
        verbose_name="Visível",
        help_text="Desmarcado remove o campo do schema final.",
    )
    mostrar_se = models.JSONField(
        null=True,
        blank=True,
        default=None,
        verbose_name="Mostrar se",
        help_text='Em branco = sempre visível. Ex: {"campo": "houve_parada", "valores": [true]}.',
    )
    formula = models.CharField(
        max_length=500,
        blank=True,
        verbose_name="Fórmula",
        help_text="Preenchida = campo calculado (só leitura). Ex: 'peso_final - peso_inicial' ou 'soma(itens.subtotal)'.",
    )
    somente_leitura = models.BooleanField(
        default=False,
        verbose_name="Só leitura",
        help_text=(
            "Mostra o valor do registro sem deixar alterar. O servidor ignora o valor "
            "enviado (na edição vale o do registro; na criação, o padrão do model)."
        ),
    )

    class Meta:
        abstract = True

    def _validar_somente_leitura(self) -> None:
        if self.somente_leitura and self.obrigatorio:
            raise ValidationError({"obrigatorio": "Campo só leitura não pode ser obrigatório."})

    def _validar_regras(self, formulario) -> None:
        """Sintaxe sempre; com o formulário salvo, também as referências e ciclos do escopo."""
        from formulario_pci import formula, regras
        from formulario_pci.schema import campos_e_inlines

        try:
            regras.normalizar_mostrar_se(self.nome, self.mostrar_se)
            if self.formula.strip():
                formula.parse(self.formula)
        except formula.ErroFormula as e:
            raise ValidationError({"formula": str(e)})
        except regras.ErroRegra as e:
            raise ValidationError({e.atributo: e.mensagem})

        if formulario is None or formulario.pk is None:
            return
        try:
            campos_e_inlines(formulario, substituir=self)
        except regras.ErroRegra as e:
            if e.campo == self.nome:
                raise ValidationError({e.atributo: e.mensagem})
            raise ValidationError({NON_FIELD_ERRORS: str(e)})
        except (ValueError, PermissionError):
            return  # auto_model ou relação inválidos: validados no Formulario/FormularioInline


class FormularioCampo(OverrideDeCampo):
    """
    Override opcional sobre um campo já incluído pela introspecção
    automática de Formulario.auto_model. Não cria campos novos que não
    existam no model-alvo — só ajusta tipo/label/obrigatoriedade/ordem/
    visibilidade/condição/fórmula do que a introspecção já encontrou.

    Exemplo:
        formulario=<cadastro-produto>, nome="preco", tipo=""  (mantém "preco" inferido)
        formulario=<cadastro-produto>, nome="telefone_fornecedor", tipo="telefone"
    """

    formulario = models.ForeignKey(
        Formulario,
        on_delete=models.CASCADE,
        related_name="campos",
        verbose_name="Formulário",
    )
    nome = models.CharField(
        max_length=100,
        verbose_name="Nome do campo",
        help_text="Deve bater com o nome de um campo do auto_model.",
    )
    config = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="Config (JSON)",
        help_text=(
            "Repassado como FieldSchema.config ao front-end. "
            'Ex. (QR Code): {"readOnly": true} = só leitura, sem botão de escanear; '
            '{"disabled": true} = desabilitado. '
            '{"opcoes": [{"value": "a", "label": "A"}]} = opções fixas (subconjunto dos '
            "choices do model, ou as opções de um campo de texto sem choices)."
        ),
    )
    etapa = models.ForeignKey(
        "FormularioEtapa",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="campos",
        verbose_name="Etapa",
        help_text="Em branco = primeira etapa.",
    )

    class Meta:
        app_label = "formulario_pci"
        verbose_name = "Campo do Formulário"
        verbose_name_plural = "Campos do Formulário"
        ordering = ["formulario", "ordem"]
        unique_together = ["formulario", "nome"]

    def __str__(self):
        return f"{self.formulario.slug} — {self.nome}"

    def clean(self):
        super().clean()
        _validar_etapa(self)
        self._validar_somente_leitura()
        self._validar_regras(getattr(self, "formulario", None))


class FormularioEtapa(models.Model):
    """
    Uma tela do formulário em etapas. Sem nenhuma etapa, o formulário é
    uma página só. Campo ou inline sem etapa vai para a primeira.
    """

    formulario = models.ForeignKey(
        Formulario, on_delete=models.CASCADE, related_name="etapas", verbose_name="Formulário",
    )
    titulo = models.CharField(max_length=200, verbose_name="Título")
    ordem = models.PositiveIntegerField(default=0, verbose_name="Ordem")

    class Meta:
        app_label = "formulario_pci"
        verbose_name = "Etapa do Formulário"
        verbose_name_plural = "Etapas do Formulário"
        ordering = ["formulario", "ordem", "pk"]

    def __str__(self):
        return f"{self.formulario.slug} — {self.titulo}"


class FormularioInline(models.Model):
    """
    Bloco de linhas repetíveis (ex.: itens de um pedido): um FK reverso do
    auto_model. Os campos da linha vêm da introspecção do model filho; a
    FK para o pai é preenchida pelo servidor.

    Exemplo:
        formulario=<pedido>, relacao="itens"  (ItemPedido.pedido, related_name="itens")
    """

    formulario = models.ForeignKey(
        Formulario, on_delete=models.CASCADE, related_name="inlines", verbose_name="Formulário",
    )
    relacao = models.CharField(
        max_length=100,
        verbose_name="Relação",
        help_text="Nome do acessor reverso no auto_model. Ex: 'itens' ou 'itempedido_set'.",
    )
    label = models.CharField(max_length=200, verbose_name="Label")
    campos_auto = models.JSONField(
        default=list,
        blank=True,
        verbose_name="Campos incluídos (auto)",
        help_text="Campos do model filho. Vazio = todos os elegíveis.",
    )
    min_linhas = models.PositiveIntegerField(default=0, verbose_name="Mínimo de linhas")
    max_linhas = models.PositiveIntegerField(
        null=True, blank=True, verbose_name="Máximo de linhas", help_text="Em branco = sem limite.",
    )
    linhas_fixas = models.BooleanField(
        default=False,
        verbose_name="Linhas fixas",
        help_text=(
            "Só edição: as linhas são as do registro, sem incluir nem remover "
            "(ex.: atender os itens de um pedido)."
        ),
    )
    ordem = models.PositiveIntegerField(default=0, verbose_name="Ordem")
    etapa = models.ForeignKey(
        FormularioEtapa,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="inlines",
        verbose_name="Etapa",
        help_text="Em branco = primeira etapa.",
    )

    class Meta:
        app_label = "formulario_pci"
        verbose_name = "Inline do Formulário"
        verbose_name_plural = "Inlines do Formulário"
        ordering = ["formulario", "ordem", "pk"]
        unique_together = ["formulario", "relacao"]

    def __str__(self):
        return f"{self.formulario.slug} — {self.relacao}"

    def clean(self):
        super().clean()
        if self.max_linhas is not None and self.max_linhas < self.min_linhas:
            raise ValidationError({"max_linhas": "Precisa ser maior ou igual ao mínimo."})
        _validar_etapa(self)
        # No Admin o formulário pode ainda não estar salvo, mas já está atribuído.
        formulario = getattr(self, "formulario", None)
        if formulario is None:
            return
        if self.linhas_fixas and not formulario.permite_edicao:
            raise ValidationError({"linhas_fixas": "Linhas fixas só valem em formulário com edição."})
        from formulario_pci.schema import relacao_do_inline

        try:
            relacao_do_inline(formulario.auto_model, self.relacao)
        except (ValueError, PermissionError) as e:
            raise ValidationError({"relacao": str(e)})


class FormularioInlineCampo(OverrideDeCampo):
    """
    Override de um campo das linhas de um inline (mesma ideia do
    FormularioCampo, sobre o model filho). Não cria campos.

    Exemplo:
        inline=<pedido.itens>, nome="subtotal", formula="quantidade * preco"
    """

    inline = models.ForeignKey(
        FormularioInline, on_delete=models.CASCADE, related_name="campos", verbose_name="Inline",
    )
    nome = models.CharField(
        max_length=100,
        verbose_name="Nome do campo",
        help_text="Deve bater com o nome de um campo do model das linhas.",
    )
    config = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="Config (JSON)",
        help_text=(
            "Repassado como FieldSchema.config ao front-end. "
            'Ex.: {"qrcode": true} = ler QR para escolher o registro (campo de escolha). '
            "Opções fixas (\"opcoes\") só no campo do formulário."
        ),
    )

    class Meta:
        app_label = "formulario_pci"
        verbose_name = "Campo do Inline"
        verbose_name_plural = "Campos do Inline"
        ordering = ["inline", "ordem"]
        unique_together = ["inline", "nome"]

    def __str__(self):
        return f"{self.inline} — {self.nome}"

    def clean(self):
        super().clean()
        if isinstance(self.config, dict) and "opcoes" in self.config:
            raise ValidationError({"config": "Opções fixas só no campo do formulário, não nas linhas."})
        self._validar_somente_leitura()
        inline = getattr(self, "inline", None)
        self._validar_regras(inline.formulario if inline is not None else None)


class EnvioProcessado(models.Model):
    """
    Registro de idempotência do submit. Um envio com o header
    `Idempotency-Key` é gravado na mesma transação dos dados: se a mesma
    chave chegar de novo (reenvio da fila offline do paginas_pci), a view
    devolve a resposta guardada em vez de gravar outra vez.

    `status` nulo = em processamento (a transação ainda não terminou).
    Limpeza: `python manage.py limpar_envios_processados`.
    """

    chave = models.UUIDField(unique=True, verbose_name="Chave")
    formulario = models.ForeignKey(
        Formulario,
        on_delete=models.CASCADE,
        related_name="envios_processados",
        verbose_name="Formulário",
    )
    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="+",
        verbose_name="Usuário",
    )
    status = models.PositiveSmallIntegerField(null=True, verbose_name="Status HTTP")
    resposta = models.JSONField(null=True, verbose_name="Resposta")
    criado_em = models.DateTimeField(auto_now_add=True, db_index=True, verbose_name="Criado em")

    class Meta:
        app_label = "formulario_pci"
        verbose_name = "Envio processado"
        verbose_name_plural = "Envios processados"
        ordering = ["-criado_em"]

    def __str__(self):
        return f"{self.formulario.slug} — {self.chave}"
