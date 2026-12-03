"""Testes da Fase 3 (inline, etapas) — models de testes_pci."""

import uuid

from django.core.exceptions import ValidationError
from django.test import TestCase

from formulario_pci import registry
from formulario_pci.models import (
    Formulario, FormularioCampo, FormularioEtapa, FormularioInline, FormularioInlineCampo,
)
from formulario_pci.gravacao import OPCAO_INDISPONIVEL
from formulario_pci.registry import register_form_handler, register_options_filter
from formulario_pci.schema import schema_do_formulario
from testes_pci.models import ItemPedido, Pedido, Produto


class ModelsTests(TestCase):
    def test_etapa_e_inline_ligados_ao_formulario(self):
        formulario = Formulario.objects.create(slug="pedido", nome="Pedido", auto_model="testes_pci.Pedido")
        etapa = FormularioEtapa.objects.create(formulario=formulario, titulo="Itens", ordem=2)
        inline = FormularioInline.objects.create(formulario=formulario, relacao="itens", label="Itens", etapa=etapa)
        FormularioCampo.objects.create(formulario=formulario, nome="cliente", etapa=etapa)

        self.assertEqual(str(etapa), "pedido — Itens")
        self.assertEqual(str(inline), "pedido — itens")
        self.assertEqual(list(formulario.etapas.all()), [etapa])
        self.assertEqual(list(formulario.inlines.all()), [inline])
        self.assertEqual(inline.min_linhas, 0)
        self.assertIsNone(inline.max_linhas)
        self.assertFalse(formulario.permite_edicao)


class InlineSchemaTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.formulario = Formulario.objects.create(
            slug="pedido", nome="Pedido", auto_model="testes_pci.Pedido", publica=True,
        )
        cls.inline = FormularioInline.objects.create(
            formulario=cls.formulario, relacao="itens", label="Itens", min_linhas=1, max_linhas=3,
        )

    def test_nested_tem_os_campos_do_filho_sem_a_fk_do_pai(self):
        nested = schema_do_formulario(self.formulario)["nested"]
        self.assertEqual(len(nested), 1)
        bloco = nested[0]
        self.assertEqual((bloco["name"], bloco["label"], bloco["min"], bloco["max"]), ("itens", "Itens", 1, 3))
        self.assertEqual([c["name"] for c in bloco["fields"]], ["produto", "quantidade"])
        self.assertEqual(bloco["fields"][0]["fk"]["endpoint"], "/api/formularios/pedido/opcoes/itens.produto/")
        self.assertEqual(set(bloco), {"name", "label", "fields", "min", "max", "fixas"})

    def test_campos_auto_do_inline(self):
        FormularioInline.objects.filter(pk=self.inline.pk).update(campos_auto=["quantidade"])
        bloco = schema_do_formulario(self.formulario)["nested"][0]
        self.assertEqual([c["name"] for c in bloco["fields"]], ["quantidade"])

    def test_override_do_campo_da_linha_sem_config(self):
        FormularioInlineCampo.objects.create(inline=self.inline, nome="quantidade", tipo="qrcode")
        bloco = schema_do_formulario(self.formulario)["nested"][0]
        quantidade = next(c for c in bloco["fields"] if c["name"] == "quantidade")
        self.assertEqual(quantidade["type"], "qrcode")

    def test_config_do_campo_da_linha_chega_ao_schema(self):
        FormularioInlineCampo.objects.create(inline=self.inline, nome="produto", config={"qrcode": True})
        bloco = schema_do_formulario(self.formulario)["nested"][0]
        produto = next(c for c in bloco["fields"] if c["name"] == "produto")
        self.assertIs(produto["config"]["qrcode"], True)
        self.assertEqual(produto["type"], "picker")

    def test_opcoes_fixas_na_linha_sao_recusadas_e_ignoradas(self):
        campo = FormularioInlineCampo(inline=self.inline, nome="produto", config={"opcoes": [{"value": 1, "label": "A"}]})
        with self.assertRaises(ValidationError):
            campo.full_clean()
        campo.save()
        produto = next(c for c in schema_do_formulario(self.formulario)["nested"][0]["fields"] if c["name"] == "produto")
        self.assertNotIn("opcoes", produto["config"])
        self.assertNotIn("opcoesFixas", produto)

    def test_sem_etapas_a_lista_vem_vazia(self):
        self.assertEqual(schema_do_formulario(self.formulario)["etapas"], [])

    def test_etapas_agrupam_campos_e_inlines_e_o_resto_vai_para_a_primeira(self):
        dados = FormularioEtapa.objects.create(formulario=self.formulario, titulo="Dados", ordem=1)
        itens = FormularioEtapa.objects.create(formulario=self.formulario, titulo="Itens", ordem=2)
        FormularioCampo.objects.create(formulario=self.formulario, nome="observacao", etapa=itens)
        FormularioInline.objects.filter(pk=self.inline.pk).update(etapa=itens)

        self.assertEqual(schema_do_formulario(self.formulario)["etapas"], [
            {"titulo": "Dados", "campos": ["cliente"], "nested": []},
            {"titulo": "Itens", "campos": ["observacao"], "nested": ["itens"]},
        ])
        self.assertTrue(dados)

    def test_etapa_vazia_some(self):
        FormularioEtapa.objects.create(formulario=self.formulario, titulo="Dados", ordem=1)
        FormularioEtapa.objects.create(formulario=self.formulario, titulo="Vazia", ordem=2)
        etapas = schema_do_formulario(self.formulario)["etapas"]
        self.assertEqual([e["titulo"] for e in etapas], ["Dados"])
        self.assertEqual(etapas[0]["nested"], ["itens"])


class InlineAdminTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.formulario = Formulario.objects.create(slug="pedido", nome="Pedido", auto_model="testes_pci.Pedido")

    def inline(self, relacao="itens", **kwargs):
        return FormularioInline(formulario=self.formulario, relacao=relacao, label="Itens", **kwargs)

    def assertInvalido(self, objeto, campo):
        with self.assertRaises(ValidationError) as ctx:
            objeto.full_clean()
        self.assertIn(campo, ctx.exception.message_dict)

    def test_relacao_valida(self):
        self.inline().full_clean()

    def test_relacao_inexistente_o2o_ou_fora_da_whitelist(self):
        for relacao in ("nao_existe", "entrega", "notas"):
            with self.subTest(relacao=relacao):
                self.assertInvalido(self.inline(relacao), "relacao")

    def test_maximo_menor_que_minimo(self):
        self.assertInvalido(self.inline(min_linhas=2, max_linhas=1), "max_linhas")

    def test_etapa_de_outro_formulario(self):
        outro = Formulario.objects.create(slug="outro", nome="Outro", auto_model="testes_pci.Pedido")
        etapa = FormularioEtapa.objects.create(formulario=outro, titulo="X")
        self.assertInvalido(self.inline(etapa=etapa), "etapa")
        self.assertInvalido(FormularioCampo(formulario=self.formulario, nome="cliente", etapa=etapa), "etapa")


class OpcoesInlineTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.formulario = Formulario.objects.create(
            slug="pedido", nome="Pedido", auto_model="testes_pci.Pedido", publica=True,
        )
        FormularioInline.objects.create(formulario=cls.formulario, relacao="itens", label="Itens")
        Produto.objects.create(nome="Arroz")
        Produto.objects.create(nome="Feijão")

    def rotulos(self, campo):
        resposta = self.client.get(f"/api/formularios/pedido/opcoes/{campo}/")
        self.assertEqual(resposta.status_code, 200)
        return [o["label"] for o in resposta.json()["opcoes"]]

    def test_opcoes_do_campo_da_linha(self):
        self.assertEqual(self.rotulos("itens.produto"), ["Arroz", "Feijão"])

    def test_campo_inexistente_ou_nao_relacional_da_404(self):
        for campo in ("itens.nao_existe", "nada.produto", "itens.quantidade", "itens.pedido"):
            with self.subTest(campo=campo):
                self.assertEqual(self.client.get(f"/api/formularios/pedido/opcoes/{campo}/").status_code, 404)

    def test_filtro_registrado_com_nome_qualificado(self):
        @register_options_filter("pedido", "itens.produto")
        def _so_arroz(queryset, request):
            return queryset.filter(nome="Arroz")

        self.addCleanup(registry._filtros_opcoes.pop, ("pedido", "itens.produto"), None)
        self.assertEqual(self.rotulos("itens.produto"), ["Arroz"])


class SubmitInlineTests(TestCase):
    URL = "/api/formularios/pedido/submit/"

    @classmethod
    def setUpTestData(cls):
        cls.formulario = Formulario.objects.create(
            slug="pedido", nome="Pedido", auto_model="testes_pci.Pedido", publica=True,
        )
        FormularioInline.objects.create(
            formulario=cls.formulario, relacao="itens", label="Itens", min_linhas=1, max_linhas=3,
        )
        cls.arroz = Produto.objects.create(nome="Arroz")
        cls.feijao = Produto.objects.create(nome="Feijão")

    def enviar(self, dados, **extra):
        return self.client.post(self.URL, dados, content_type="application/json", **extra)

    def item(self, produto=None, quantidade=1):
        return {"produto": (produto or self.arroz).pk, "quantidade": quantidade}

    def test_cria_mestre_e_linhas(self):
        resposta = self.enviar({"cliente": "Ana", "itens": [self.item(quantidade=2), self.item(self.feijao)]})
        self.assertEqual(resposta.status_code, 201)
        pedido = Pedido.objects.get()
        self.assertEqual(resposta.json(), {"id": pedido.pk})
        self.assertEqual(
            list(pedido.itens.order_by("pk").values_list("produto__nome", "quantidade")),
            [("Arroz", 2), ("Feijão", 1)],
        )

    def test_linha_invalida_nao_grava_nada(self):
        resposta = self.enviar({"cliente": "Ana", "itens": [self.item(), {"produto": self.arroz.pk}]})
        self.assertEqual(resposta.status_code, 400)
        erros = resposta.json()["itens"]
        self.assertEqual(erros[0], {})
        self.assertIn("quantidade", erros[1])
        self.assertFalse(Pedido.objects.exists())

    def test_erros_do_mestre_e_das_linhas_juntos(self):
        resposta = self.enviar({"itens": [{"produto": self.arroz.pk}]})
        self.assertEqual(resposta.status_code, 400)
        self.assertEqual(set(resposta.json()), {"cliente", "itens"})

    def test_minimo_e_maximo(self):
        self.assertEqual(self.enviar({"cliente": "Ana", "itens": []}).json(), {"itens": ["Mínimo de 1 item(ns)."]})
        self.assertEqual(self.enviar({"cliente": "Ana"}).json(), {"itens": ["Mínimo de 1 item(ns)."]})
        quatro = [self.item() for _ in range(4)]
        self.assertEqual(self.enviar({"cliente": "Ana", "itens": quatro}).json(), {"itens": ["Máximo de 3 item(ns)."]})

    def test_formato_invalido(self):
        for itens in ("x", [1], {"a": 1}):
            with self.subTest(itens=itens):
                resposta = self.enviar({"cliente": "Ana", "itens": itens})
                self.assertEqual(resposta.json(), {"itens": ["Formato inválido."]})

    def test_removidos_so_valem_na_edicao(self):
        resposta = self.enviar({"cliente": "Ana", "itens": [self.item()], "_removidos": {"itens": [1]}})
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("_removidos", resposta.json())

    def test_filtro_de_opcoes_qualificado_vale_no_submit(self):
        @register_options_filter("pedido", "itens.produto")
        def _so_arroz(queryset, request):
            return queryset.filter(nome="Arroz")

        self.addCleanup(registry._filtros_opcoes.pop, ("pedido", "itens.produto"), None)
        resposta = self.enviar({"cliente": "Ana", "itens": [self.item(self.feijao)]})
        self.assertEqual(resposta.status_code, 400)
        self.assertEqual(resposta.json()["itens"][0]["produto"], [OPCAO_INDISPONIVEL])

    def test_handler_recebe_as_linhas_validadas(self):
        recebidos = []

        @register_form_handler("teste_pedido")
        def _handler(dados, request):
            recebidos.append(dados)
            return {"ok": True}

        self.addCleanup(registry._handlers.pop, "teste_pedido", None)
        Formulario.objects.filter(pk=self.formulario.pk).update(handler="teste_pedido")

        resposta = self.enviar({"cliente": "Ana", "itens": [self.item(quantidade=2)]})
        self.assertEqual(resposta.status_code, 201)
        self.assertEqual(resposta.json(), {"ok": True})
        self.assertEqual(recebidos[0]["cliente"], "Ana")
        self.assertEqual(recebidos[0]["itens"], [{"produto": self.arroz, "quantidade": 2}])
        self.assertFalse(Pedido.objects.exists())

    def test_reenvio_com_a_mesma_chave_nao_duplica_itens(self):
        chave = str(uuid.uuid4())
        dados = {"cliente": "Ana", "itens": [self.item()]}
        self.assertEqual(self.enviar(dados, HTTP_IDEMPOTENCY_KEY=chave).status_code, 201)
        segunda = self.enviar(dados, HTTP_IDEMPOTENCY_KEY=chave)
        self.assertEqual(segunda["Idempotent-Replay"], "true")
        self.assertEqual(ItemPedido.objects.count(), 1)
