"""Testes da Fase 6 (campos condicionais e calculados) — models de testes_pci."""

import json
from decimal import Decimal
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import SimpleTestCase, TestCase

from formulario_pci import formula, regras
from formulario_pci.models import Formulario, FormularioCampo, FormularioInline, FormularioInlineCampo
from formulario_pci.schema import FormularioIndisponivel, formulario_para_embutir, schema_do_formulario
from testes_pci.models import Apontamento, ItemApontamento

CASOS = json.loads(
    (Path(__file__).parent / "frontend" / "src" / "regras" / "casos_formula.json").read_text(encoding="utf-8")
)


class FormulaTests(SimpleTestCase):
    def test_casos_compartilhados_com_o_front(self):
        for caso in CASOS:
            with self.subTest(caso["nome"]):
                arvore = formula.parse(caso["formula"])
                self.assertEqual(arvore, caso["ast"])
                valor = formula.avaliar(arvore, caso["valores"], caso.get("linhas") or {})
                esperado = None if caso["esperado"] is None else Decimal(caso["esperado"])
                self.assertEqual(formula.arredondar(valor, caso["casas"]), esperado)

    def test_erros_de_sintaxe(self):
        casos = {
            "": "Fórmula vazia.",
            "   ": "Fórmula vazia.",
            "a +": "Fórmula incompleta.",
            "(a": "Fórmula incompleta.",
            "a $ b": "Caractere inesperado '$' na posição 3.",
            "a b": "'b' inesperado na posição 3.",
            "1..2": "'.' inesperado na posição 2.",
            "soma(itens)": "')' inesperado na posição 11.",
        }
        for texto, mensagem in casos.items():
            with self.subTest(texto=texto):
                with self.assertRaises(formula.ErroFormula) as ctx:
                    formula.parse(texto)
                self.assertEqual(str(ctx.exception), mensagem)

    def test_campo_chamado_soma_sem_parenteses(self):
        self.assertEqual(formula.parse("soma + 1"), {"op": "+", "a": {"campo": "soma"}, "b": {"num": "1"}})

    def test_referencias(self):
        arvore = formula.parse("a + soma(itens.x) * -b")
        self.assertEqual(formula.referencias(arvore), ({"a", "b"}, {("itens", "x")}))

    def test_valores_nao_finitos_contam_como_vazio(self):
        self.assertIsNone(formula.avaliar({"campo": "a"}, {"a": "NaN"}))
        self.assertIsNone(formula.avaliar({"campo": "a"}, {"a": True}))


def campo(nome, tipo="number", **extra):
    return {"name": nome, "type": tipo, "label": nome, "required": False,
            "options": None, "fk": None, "config": {}, **extra}


def calculado(nome, texto, casas=None):
    return campo(nome, formula=formula.parse(texto), config={} if casas is None else {"casas": casas})


def se(campo_controlador, *valores):
    return {"campo": campo_controlador, "valores": list(valores)}


class CondicaoTests(SimpleTestCase):
    def test_compara_como_texto(self):
        condicao = se("x", True, 3, "B")
        casos = [
            (True, True), (False, False), (3, True), ("3", True), (3.0, True), ("B", True), ("b", False),
            (None, False), ("", False), ([], False), (["1", "3"], True), (["1"], False),
        ]
        for valor, casa in casos:
            with self.subTest(valor=valor):
                self.assertEqual(regras.condicao_casa(condicao, valor), casa)

    def test_negar_inverte_e_vazio_casa(self):
        condicao = {**se("x", "kg", "l"), "negar": True}
        for valor, casa in (("kg", False), ("l", False), ("un", True), (None, True), ("", True), ([], True),
                            (["un", "kg"], False), (["un"], True)):
            with self.subTest(valor=valor):
                self.assertEqual(regras.condicao_casa(condicao, valor), casa)

    def test_normalizar_negar(self):
        self.assertEqual(regras.normalizar_mostrar_se("q", {**se("x", 1), "negar": True}), {**se("x", 1), "negar": True})
        self.assertEqual(regras.normalizar_mostrar_se("q", {**se("x", 1), "negar": False}), se("x", 1))
        for invalido in ("sim", 1, None):
            with self.subTest(negar=invalido):
                with self.assertRaises(regras.ErroRegra):
                    regras.normalizar_mostrar_se("q", {**se("x", 1), "negar": invalido})

    def test_false_casa_com_false(self):
        self.assertTrue(regras.condicao_casa(se("x", False), False))

    def test_normalizar(self):
        for vazio in (None, "", {}):
            self.assertIsNone(regras.normalizar_mostrar_se("motivo", vazio))
        self.assertEqual(regras.normalizar_mostrar_se("motivo", se("x", 1)), se("x", 1))
        for invalido in ("x", [1], {"campo": "a"}, {"campo": "a", "valores": []}, {"campo": "", "valores": [1]},
                         {"campo": "a", "valores": [[1]]}, {"campo": "a", "valores": 1}):
            with self.subTest(invalido=invalido):
                with self.assertRaises(regras.ErroRegra) as ctx:
                    regras.normalizar_mostrar_se("motivo", invalido)
                self.assertEqual((ctx.exception.campo, ctx.exception.atributo), ("motivo", "mostrar_se"))


class ValorLimpoTests(SimpleTestCase):
    def test_por_tipo_de_campo(self):
        f = Apontamento._meta.get_field
        self.assertIsNone(regras.valor_limpo(f("duracao")))
        self.assertEqual(regras.valor_limpo(f("motivo")), "")
        self.assertEqual(regras.valor_limpo(f("turno")), "A")
        self.assertIs(regras.valor_limpo(f("houve_parada")), False)
        self.assertIs(regras.valor_limpo(f("codigo")), regras.SEM_VALOR)

    def test_casas(self):
        self.assertEqual(regras.casas(Apontamento._meta.get_field("ganho")), 2)
        self.assertEqual(regras.casas(ItemApontamento._meta.get_field("quantidade")), 0)
        self.assertIsNone(regras.casas(Apontamento._meta.get_field("motivo")))


class ValidarEscopoTests(SimpleTestCase):
    ITENS = {"itens": [campo("subtotal"), campo("observacao", "text")]}

    def validar(self, campos, inlines=None):
        regras.validar_escopo(campos, Apontamento, inlines)

    def assertErro(self, campos, campo_com_erro, atributo, trecho, inlines=None):
        with self.assertRaises(regras.ErroRegra) as ctx:
            self.validar(campos, inlines)
        self.assertEqual((ctx.exception.campo, ctx.exception.atributo), (campo_com_erro, atributo))
        self.assertIn(trecho, ctx.exception.mensagem)

    def test_regras_validas(self):
        self.validar([
            campo("houve_parada", "checkbox"),
            campo("motivo", "text", mostrarSe=se("houve_parada", True)),
            campo("peso_inicial"), campo("peso_final"),
            calculado("ganho", "peso_final - peso_inicial"),
            calculado("total", "soma(itens.subtotal) + ganho"),
        ], self.ITENS)

    def test_mostrar_se(self):
        self.assertErro([campo("motivo", "text", mostrarSe=se("motivo", 1))], "motivo", "mostrar_se", "si mesmo")
        self.assertErro([campo("motivo", "text", mostrarSe=se("nao_existe", 1))], "motivo", "mostrar_se",
                        "'nao_existe' não está no formulário")
        self.assertErro([campo("houve_parada", "checkbox"), campo("codigo", "text", mostrarSe=se("houve_parada", True))],
                        "codigo", "mostrar_se", "precisa aceitar vazio")

    def test_formula(self):
        self.assertErro([campo("motivo", "text", formula=formula.parse("1"))], "motivo", "formula", "Só campos numéricos")
        self.assertErro([calculado("ganho", "x + 1")], "ganho", "formula", "'x' não está no formulário")
        self.assertErro([campo("motivo", "text"), calculado("ganho", "motivo + 1")], "ganho", "formula",
                        "'motivo' não é numérico")
        self.assertErro([calculado("ganho", "soma(itens.subtotal)")], "ganho", "formula",
                        "só vale nos campos do formulário principal")
        self.assertErro([calculado("ganho", "soma(itens.subtotal)")], "ganho", "formula",
                        "inline 'itens' não está", inlines={})
        self.assertErro([calculado("ganho", "soma(itens.observacao)")], "ganho", "formula",
                        "'itens.observacao' não é uma coluna numérica", inlines=self.ITENS)

    def test_ciclo(self):
        with self.assertRaises(regras.ErroRegra) as ctx:
            self.validar([calculado("ganho", "total + 1"), calculado("total", "ganho + 1")])
        self.assertIn("Ciclo entre campos: ganho → total → ganho.", ctx.exception.mensagem)
        with self.assertRaises(regras.ErroRegra):
            self.validar([calculado("ganho", "ganho + 1")])


class AplicarTests(SimpleTestCase):
    CAMPOS = [
        campo("houve_parada", "checkbox"),
        campo("motivo", "text", mostrarSe=se("houve_parada", True)),
        campo("duracao", mostrarSe=se("motivo", "quebra")),
        campo("peso_inicial"), campo("peso_final"),
        calculado("ganho", "peso_final - peso_inicial", casas=2),
        calculado("total", "soma(itens.subtotal) + duracao", casas=2),
    ]

    def aplicar(self, valores, linhas=None):
        return regras.aplicar(self.CAMPOS, Apontamento, valores, linhas)

    def test_escondido_limpa_em_cascata(self):
        resultado = self.aplicar({"houve_parada": False, "motivo": "quebra", "duracao": 30})
        self.assertEqual((resultado["motivo"], resultado["duracao"]), ("", None))

    def test_visivel_fica_como_veio(self):
        resultado = self.aplicar({"houve_parada": True, "motivo": "quebra", "duracao": 30})
        self.assertEqual((resultado["motivo"], resultado["duracao"]), ("quebra", 30))

    def test_calculado_sobrescreve_o_enviado(self):
        resultado = self.aplicar({"peso_inicial": "10", "peso_final": 12.345, "ganho": 999})
        self.assertEqual(resultado["ganho"], Decimal("2.35"))

    def test_campo_escondido_na_formula_conta_como_vazio(self):
        resultado = self.aplicar({"houve_parada": False, "duracao": 30}, {"itens": [{"subtotal": 1}]})
        self.assertIsNone(resultado["total"])

    def test_soma_das_linhas(self):
        valores = {"houve_parada": True, "motivo": "quebra", "duracao": 1}
        resultado = self.aplicar(valores, {"itens": [{"subtotal": Decimal("2.50")}, {"subtotal": 3}]})
        self.assertEqual(resultado["total"], Decimal("6.50"))

    def test_nao_altera_o_original(self):
        valores = {"houve_parada": False, "motivo": "quebra"}
        self.aplicar(valores)
        self.assertEqual(valores, {"houve_parada": False, "motivo": "quebra"})


def criar_apontamento(**kwargs) -> tuple[Formulario, FormularioInline]:
    """Formulário com motivo/duracao condicionais, ganho/total calculados e linhas com subtotal e observação."""
    formulario = Formulario.objects.create(
        slug="apontamento", nome="Apontamento", auto_model="testes_pci.Apontamento", publica=True,
        campos_auto=["houve_parada", "motivo", "duracao", "peso_inicial", "peso_final", "ganho", "total"], **kwargs,
    )
    inline = FormularioInline.objects.create(formulario=formulario, relacao="itens", label="Itens")
    FormularioCampo.objects.create(formulario=formulario, nome="motivo", mostrar_se=se("houve_parada", True))
    FormularioCampo.objects.create(formulario=formulario, nome="duracao", mostrar_se=se("motivo", "quebra"))
    FormularioCampo.objects.create(formulario=formulario, nome="ganho", formula="peso_final - peso_inicial")
    FormularioCampo.objects.create(formulario=formulario, nome="total", formula="soma(itens.subtotal)")
    FormularioInlineCampo.objects.create(inline=inline, nome="subtotal", formula="quantidade * preco")
    FormularioInlineCampo.objects.create(inline=inline, nome="observacao", label="Obs", mostrar_se=se("brinde", True))
    FormularioInlineCampo.objects.create(inline=inline, nome="brinde", ordem=1)
    return formulario, inline


class SchemaRegrasTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.formulario, cls.inline = criar_apontamento()

    def schema(self):
        return schema_do_formulario(self.formulario)

    def test_mestre_leva_mostrar_se_e_formula(self):
        campos = {c["name"]: c for c in self.schema()["fields"]}
        self.assertEqual(campos["motivo"]["mostrarSe"], se("houve_parada", True))
        self.assertEqual(campos["ganho"]["formula"], {"op": "-", "a": {"campo": "peso_final"}, "b": {"campo": "peso_inicial"}})
        self.assertTrue(campos["ganho"]["readonly"])
        self.assertFalse(campos["ganho"]["required"])
        self.assertEqual(campos["ganho"]["config"], {"passo": "0.01", "casas": 2})
        self.assertFalse({"mostrarSe", "formula", "readonly"} & set(campos["peso_inicial"]))

    def test_linhas_do_inline_com_override(self):
        linha = self.schema()["nested"][0]["fields"]
        self.assertEqual([c["name"] for c in linha], ["quantidade", "preco", "subtotal", "observacao", "brinde"])
        por_nome = {c["name"]: c for c in linha}
        self.assertEqual(por_nome["subtotal"]["formula"]["op"], "*")
        self.assertEqual(por_nome["subtotal"]["config"], {"passo": "0.01", "casas": 2})
        self.assertEqual(por_nome["observacao"]["label"], "Obs")
        self.assertEqual(por_nome["observacao"]["mostrarSe"], se("brinde", True))

    def test_override_invisivel_na_linha(self):
        FormularioInlineCampo.objects.filter(nome="observacao").update(visivel=False)
        self.assertNotIn("observacao", [c["name"] for c in self.schema()["nested"][0]["fields"]])

    def test_regra_que_ficou_invalida_deixa_o_formulario_indisponivel(self):
        FormularioCampo.objects.filter(nome="ganho").update(formula="peso_final - nao_existe")
        with self.assertRaises(FormularioIndisponivel):
            formulario_para_embutir("apontamento")


class AdminRegrasTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.formulario = Formulario.objects.create(slug="ap", nome="Ap", auto_model="testes_pci.Apontamento")
        cls.inline = FormularioInline.objects.create(formulario=cls.formulario, relacao="itens", label="Itens")

    def campo(self, nome, **kwargs):
        return FormularioCampo(formulario=self.formulario, nome=nome, **kwargs)

    def assertInvalido(self, objeto, atributo):
        with self.assertRaises(ValidationError) as ctx:
            objeto.full_clean()
        self.assertIn(atributo, ctx.exception.message_dict)

    def test_regras_validas(self):
        self.campo("ganho", formula="peso_final - peso_inicial").full_clean()
        self.campo("motivo", mostrar_se=se("houve_parada", True)).full_clean()
        FormularioInlineCampo(inline=self.inline, nome="subtotal", formula="quantidade * preco").full_clean()

    def test_erros_vao_para_o_atributo(self):
        self.assertInvalido(self.campo("ganho", formula="peso_final -"), "formula")
        self.assertInvalido(self.campo("ganho", formula="x + 1"), "formula")
        self.assertInvalido(self.campo("motivo", mostrar_se={"campo": "houve_parada"}), "mostrar_se")
        self.assertInvalido(self.campo("codigo", mostrar_se=se("houve_parada", True)), "mostrar_se")
        self.assertInvalido(FormularioInlineCampo(inline=self.inline, nome="subtotal", formula="soma(itens.preco)"), "formula")

    def test_ciclo_com_override_ja_salvo_vai_para_o_formulario(self):
        FormularioCampo.objects.create(formulario=self.formulario, nome="ganho", formula="total + 1")
        self.assertInvalido(self.campo("total", formula="ganho + 1"), "__all__")

    def test_formulario_ainda_nao_salvo_so_confere_a_sintaxe(self):
        novo = Formulario(slug="novo", nome="Novo", auto_model="testes_pci.Apontamento")
        with self.assertRaises(ValidationError) as ctx:
            FormularioCampo(formulario=novo, nome="ganho", formula="1 +").clean()
        self.assertIn("formula", ctx.exception.message_dict)
        FormularioCampo(formulario=novo, nome="ganho", formula="x + 1").clean()

    def test_tela_dos_campos_da_linha_no_admin(self):
        admin = get_user_model().objects.create_superuser("admin", password="x")
        self.client.force_login(admin)
        resposta = self.client.get(f"/admin/formulario_pci/formularioinline/{self.inline.pk}/change/")
        self.assertEqual(resposta.status_code, 200)
        self.assertContains(resposta, "formula")


class GravacaoRegrasTests(TestCase):
    URL = "/api/formularios/apontamento/submit/"

    @classmethod
    def setUpTestData(cls):
        cls.formulario, _ = criar_apontamento(permite_edicao=True)
        cls.usuario = get_user_model().objects.create_user("ana", password="x")

    def enviar(self, **dados):
        return self.client.post(self.URL, {"peso_inicial": "10.00", "peso_final": "12.50", **dados},
                                content_type="application/json")

    def put(self, apontamento, **dados):
        self.client.force_login(self.usuario)
        return self.client.put(f"/api/formularios/apontamento/registro/{apontamento.pk}/",
                               {"peso_inicial": "10.00", "peso_final": "12.50", **dados},
                               content_type="application/json")

    def test_escondido_limpa_em_cascata(self):
        self.assertEqual(self.enviar(houve_parada=False, motivo="quebra", duracao=30).status_code, 201)
        apontamento = Apontamento.objects.get()
        self.assertEqual((apontamento.motivo, apontamento.duracao), ("", None))

    def test_visivel_grava(self):
        self.assertEqual(self.enviar(houve_parada=True, motivo="quebra", duracao=30).status_code, 201)
        apontamento = Apontamento.objects.get()
        self.assertEqual((apontamento.motivo, apontamento.duracao), ("quebra", 30))

    def test_calculado_ignora_o_valor_enviado(self):
        self.enviar(ganho="999")
        self.assertEqual(Apontamento.objects.get().ganho, Decimal("2.50"))

    def test_linhas_calculadas_escondidas_e_total(self):
        resposta = self.enviar(itens=[
            {"quantidade": 2, "preco": "1.25", "subtotal": "0", "brinde": False, "observacao": "some"},
            {"quantidade": 1, "preco": "3.00", "brinde": True, "observacao": "fica"},
        ])
        self.assertEqual(resposta.status_code, 201, resposta.content)
        apontamento = Apontamento.objects.get()
        self.assertEqual(
            list(apontamento.itens.order_by("pk").values_list("subtotal", "observacao")),
            [(Decimal("2.50"), ""), (Decimal("3.00"), "fica")],
        )
        self.assertEqual(apontamento.total, Decimal("5.50"))

    def test_edicao_soma_linha_nao_enviada_e_tira_a_removida(self):
        apontamento = Apontamento.objects.create(peso_inicial=1, peso_final=1)
        i1 = ItemApontamento.objects.create(apontamento=apontamento, quantidade=1, preco=1, subtotal=1)
        i2 = ItemApontamento.objects.create(apontamento=apontamento, quantidade=1, preco=2, subtotal=2)
        ItemApontamento.objects.create(apontamento=apontamento, quantidade=1, preco=4, subtotal=4)
        resposta = self.put(apontamento, itens=[{"id": i1.pk, "quantidade": 1, "preco": "10.00"}],
                            _removidos={"itens": [i2.pk]})
        self.assertEqual(resposta.status_code, 200, resposta.content)
        apontamento.refresh_from_db()
        self.assertEqual((apontamento.total, apontamento.ganho), (Decimal("14.00"), Decimal("2.50")))

    def test_edicao_limpa_o_valor_antigo_do_escondido(self):
        apontamento = Apontamento.objects.create(
            houve_parada=True, motivo="quebra", duracao=30, peso_inicial=1, peso_final=1,
        )
        self.assertEqual(self.put(apontamento, houve_parada=False, motivo="quebra").status_code, 200)
        apontamento.refresh_from_db()
        self.assertEqual((apontamento.motivo, apontamento.duracao), ("", None))
