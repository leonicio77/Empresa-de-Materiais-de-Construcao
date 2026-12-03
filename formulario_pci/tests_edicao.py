"""Testes da edição de registros (Fase 3, parte 4b) — models de testes_pci."""

import uuid

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase

from formulario_pci import registry
from formulario_pci.models import Formulario, FormularioInline
from formulario_pci.registry import register_edit_filter, register_edit_handler, register_form_handler
from formulario_pci.schema import formulario_para_embutir
from testes_pci.models import ItemPedido, Pedido, Produto


class RegistryEdicaoTests(TestCase):
    def test_handler_de_edicao_registrado(self):
        @register_edit_handler("teste_reg")
        def _handler(instancia, dados, removidos, request):
            return {"ok": instancia}

        self.addCleanup(registry._handlers_edicao.pop, "teste_reg", None)
        self.assertTrue(registry.tem_handler_de_edicao("teste_reg"))
        self.assertEqual(registry.executar_edicao("teste_reg", 1, {}, {}, None), {"ok": 1})
        with self.assertRaises(ValueError):
            registry.executar_edicao("nao_existe", 1, {}, {}, None)

    def test_filtro_de_edicao_registrado(self):
        @register_edit_filter("pedido")
        def _filtro(queryset, request):
            return queryset

        self.addCleanup(registry._filtros_edicao.pop, "pedido", None)
        self.assertIs(registry.filtro_de_edicao("pedido"), _filtro)
        self.assertIsNone(registry.filtro_de_edicao("outro"))

    def test_admin_recusa_edicao_com_handler_sem_handler_de_edicao(self):
        formulario = Formulario(
            slug="pedido", nome="Pedido", auto_model="testes_pci.Pedido", handler="so_criacao", permite_edicao=True,
        )
        with self.assertRaises(ValidationError) as ctx:
            formulario.full_clean()
        self.assertIn("permite_edicao", ctx.exception.message_dict)

        formulario.handler = ""
        formulario.full_clean()


class EdicaoTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", password="x")
        cls.formulario = Formulario.objects.create(
            slug="pedido", nome="Pedido", auto_model="testes_pci.Pedido", permite_edicao=True,
        )
        FormularioInline.objects.create(formulario=cls.formulario, relacao="itens", label="Itens", min_linhas=1)
        cls.arroz = Produto.objects.create(nome="Arroz")
        cls.feijao = Produto.objects.create(nome="Feijão")
        cls.pedido = Pedido.objects.create(cliente="Ana")
        cls.i1 = ItemPedido.objects.create(pedido=cls.pedido, produto=cls.arroz, quantidade=2)
        cls.i2 = ItemPedido.objects.create(pedido=cls.pedido, produto=cls.feijao, quantidade=1)

    def setUp(self):
        self.client.force_login(self.usuario)

    def url(self, pk=None):
        return f"/api/formularios/pedido/registro/{self.pedido.pk if pk is None else pk}/"

    def put(self, dados, pk=None, **extra):
        return self.client.put(self.url(pk), dados, content_type="application/json", **extra)

    def itens(self):
        return list(self.pedido.itens.order_by("pk").values_list("produto__nome", "quantidade"))

    def test_get_devolve_mestre_e_linhas(self):
        resposta = self.client.get(self.url())
        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta["Cache-Control"], "no-store")
        self.assertEqual(resposta.json(), {
            "cliente": "Ana",
            "observacao": "",
            "itens": [
                {"id": self.i1.pk, "produto": self.arroz.pk, "quantidade": 2},
                {"id": self.i2.pk, "produto": self.feijao.pk, "quantidade": 1},
            ],
        })

    def test_put_atualiza_cria_e_remove_so_os_listados(self):
        ItemPedido.objects.create(pedido=self.pedido, produto=self.arroz, quantidade=5)  # de outra pessoa
        resposta = self.put({
            "cliente": "Ana Maria",
            "itens": [
                {"id": self.i1.pk, "produto": self.arroz.pk, "quantidade": 3},
                {"produto": self.feijao.pk, "quantidade": 7},
            ],
            "_removidos": {"itens": [self.i2.pk]},
        })
        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json(), {"id": self.pedido.pk})
        self.pedido.refresh_from_db()
        self.assertEqual(self.pedido.cliente, "Ana Maria")
        self.assertEqual(self.itens(), [("Arroz", 3), ("Arroz", 5), ("Feijão", 7)])

    def test_exige_login_mesmo_em_formulario_publico(self):
        Formulario.objects.filter(pk=self.formulario.pk).update(publica=True)
        self.client.logout()
        self.assertEqual(self.client.get(self.url()).status_code, 401)
        self.assertEqual(self.put({"cliente": "X"}).status_code, 401)

    def test_formulario_sem_edicao_da_403(self):
        Formulario.objects.filter(pk=self.formulario.pk).update(permite_edicao=False)
        self.assertEqual(self.client.get(self.url()).status_code, 403)

    def test_registro_inexistente_ou_pk_invalida_da_404(self):
        self.assertEqual(self.client.get(self.url(999999)).status_code, 404)
        self.assertEqual(self.client.get(self.url("abc")).status_code, 404)

    def test_filtro_de_edicao(self):
        @register_edit_filter("pedido")
        def _so_bia(queryset, request):
            return queryset.filter(cliente="Bia")

        self.addCleanup(registry._filtros_edicao.pop, "pedido", None)
        self.assertEqual(self.client.get(self.url()).status_code, 404)
        self.assertEqual(self.put({"cliente": "X", "itens": []}).status_code, 404)

    def test_linha_de_outro_pedido_da_400(self):
        outro = Pedido.objects.create(cliente="Bia")
        alheio = ItemPedido.objects.create(pedido=outro, produto=self.arroz, quantidade=1)
        resposta = self.put({"cliente": "Ana", "itens": [{"id": alheio.pk, "produto": self.arroz.pk, "quantidade": 9}]})
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("id", resposta.json()["itens"][0])
        resposta = self.put({"cliente": "Ana", "_removidos": {"itens": [alheio.pk]}})
        self.assertEqual(resposta.json(), {"itens": ["Item removido não pertence a este registro."]})
        self.assertEqual(ItemPedido.objects.filter(pk=alheio.pk, quantidade=1).count(), 1)

    def test_minimo_conta_o_resultado_final(self):
        resposta = self.put({"cliente": "Ana", "_removidos": {"itens": [self.i1.pk, self.i2.pk]}})
        self.assertEqual(resposta.json(), {"itens": ["Mínimo de 1 item(ns)."]})
        self.assertEqual(self.put({"cliente": "Ana", "_removidos": {"itens": [self.i1.pk]}}).status_code, 200)
        self.assertEqual(self.itens(), [("Feijão", 1)])

    def test_reenvio_do_put_nao_cria_de_novo(self):
        chave = str(uuid.uuid4())
        dados = {"cliente": "Ana", "itens": [{"produto": self.arroz.pk, "quantidade": 4}]}
        self.assertEqual(self.put(dados, HTTP_IDEMPOTENCY_KEY=chave).status_code, 200)
        segunda = self.put(dados, HTTP_IDEMPOTENCY_KEY=chave)
        self.assertEqual(segunda.status_code, 200)
        self.assertEqual(segunda["Idempotent-Replay"], "true")
        self.assertEqual(len(self.itens()), 3)

    def test_handler_de_edicao(self):
        chamadas = []

        @register_edit_handler("teste_edicao")
        def _editar(instancia, dados, removidos, request):
            chamadas.append((instancia.pk, dados, removidos))
            return {"editado": instancia.pk}

        self.addCleanup(registry._handlers_edicao.pop, "teste_edicao", None)
        Formulario.objects.filter(pk=self.formulario.pk).update(handler="teste_edicao")

        resposta = self.put({
            "cliente": "X",
            "itens": [{"id": self.i1.pk, "produto": self.arroz.pk, "quantidade": 9}],
            "_removidos": {"itens": [self.i2.pk]},
        })
        self.assertEqual(resposta.json(), {"editado": self.pedido.pk})
        pk, dados, removidos = chamadas[0]
        self.assertEqual(pk, self.pedido.pk)
        self.assertEqual(dados["itens"], [{"id": self.i1.pk, "produto": self.arroz, "quantidade": 9}])
        self.assertEqual(removidos, {"itens": [self.i2.pk]})
        self.assertEqual(self.itens(), [("Arroz", 2), ("Feijão", 1)])  # o handler decide o que gravar

    def test_handler_sem_handler_de_edicao_da_400(self):
        @register_form_handler("so_criacao")
        def _criar(dados, request):
            return {}

        self.addCleanup(registry._handlers.pop, "so_criacao", None)
        Formulario.objects.filter(pk=self.formulario.pk).update(handler="so_criacao")
        resposta = self.put({"cliente": "X", "itens": []})
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("erro", resposta.json())

    def test_embutido_tem_permite_edicao_e_registro_url(self):
        embutido = formulario_para_embutir("pedido")
        self.assertTrue(embutido["permite_edicao"])
        self.assertEqual(embutido["registro_url"], "/api/formularios/pedido/registro/__id__/")

    def test_ids_repetidos_sao_recusados(self):
        resposta = self.put({"cliente": "Ana", "_removidos": {"itens": [self.i2.pk, self.i2.pk]}})
        self.assertEqual(resposta.status_code, 400)
        self.assertEqual(resposta.json(), {"itens": ["Item repetido."]})
        self.assertEqual(len(self.itens()), 2)
        resposta = self.put({"cliente": "Ana", "itens": [
            {"id": self.i1.pk, "produto": self.arroz.pk, "quantidade": 3},
            {"id": self.i1.pk, "produto": self.arroz.pk, "quantidade": 4},
        ]})
        self.assertEqual(resposta.status_code, 400)
        self.assertEqual(resposta.json(), {"itens": ["Item repetido."]})
        self.assertEqual(self.itens(), [("Arroz", 2), ("Feijão", 1)])



class SoEdicaoTests(TestCase):
    """Formulario.permite_criacao = False: só edita registros existentes."""

    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("bia", password="x")
        cls.formulario = Formulario.objects.create(
            slug="so-edicao", nome="Só edição", auto_model="testes_pci.Pedido",
            permite_edicao=True, permite_criacao=False,
        )
        cls.pedido = Pedido.objects.create(cliente="Bia")

    def setUp(self):
        self.client.force_login(self.usuario)

    def test_sem_criacao_exige_edicao(self):
        formulario = Formulario(slug="x", nome="X", auto_model="testes_pci.Pedido", permite_criacao=False)
        with self.assertRaises(ValidationError) as ctx:
            formulario.full_clean()
        self.assertIn("permite_criacao", ctx.exception.message_dict)

    def test_envio_de_criacao_recusado_sem_gravar(self):
        antes = Pedido.objects.count()
        resposta = self.client.post("/api/formularios/so-edicao/submit/", {"cliente": "Nova"},
                                    content_type="application/json")
        self.assertEqual(resposta.status_code, 405)
        self.assertIn("só edita registros existentes", resposta.json()["erro"])
        self.assertEqual(Pedido.objects.count(), antes)

    def test_edicao_continua_funcionando(self):
        resposta = self.client.put(f"/api/formularios/so-edicao/registro/{self.pedido.pk}/", {"cliente": "Bia S."},
                                   content_type="application/json")
        self.assertEqual(resposta.status_code, 200, resposta.content)
        self.pedido.refresh_from_db()
        self.assertEqual(self.pedido.cliente, "Bia S.")

    def test_embutido_informa_permite_criacao(self):
        self.assertFalse(formulario_para_embutir("so-edicao")["permite_criacao"])
        Formulario.objects.filter(pk=self.formulario.pk).update(permite_criacao=True)
        self.assertTrue(formulario_para_embutir("so-edicao")["permite_criacao"])

    def test_sem_login_continua_401_antes_do_405(self):
        self.client.logout()
        resposta = self.client.post("/api/formularios/so-edicao/submit/", {"cliente": "X"},
                                    content_type="application/json")
        self.assertEqual(resposta.status_code, 401)


class PassoDoCampoNumericoTests(TestCase):
    """config.passo: o input "number" do navegador recusa 1,5 sem um step compatível."""

    def test_passo_por_tipo_de_campo(self):
        from django.db import models

        from formulario_pci.auto_schema import gerar_schema_automatico
        from testes_pci.models import Apontamento

        config = {c["name"]: c["config"] for c in gerar_schema_automatico(Apontamento)}
        self.assertEqual(config["peso_inicial"], {"passo": "0.01"})
        self.assertEqual(config["duracao"], {})
        self.assertEqual(config["codigo"], {})
        decimal_sem_casas = models.DecimalField(max_digits=5, decimal_places=0)
        decimal_quatro = models.DecimalField(max_digits=9, decimal_places=4)
        from formulario_pci.auto_schema import _config_base

        self.assertEqual(_config_base(decimal_sem_casas), {"passo": "1"})
        self.assertEqual(_config_base(decimal_quatro), {"passo": "0.0001"})
        self.assertEqual(_config_base(models.FloatField()), {"passo": "any"})

    def test_passo_chega_ao_schema_com_override_de_tipo(self):
        from formulario_pci.models import FormularioCampo

        formulario = Formulario.objects.create(slug="ap", nome="Ap", auto_model="testes_pci.Apontamento",
                                               campos_auto=["peso_inicial", "codigo"])
        FormularioCampo.objects.create(formulario=formulario, nome="peso_inicial", tipo="number")
        campos = {c["name"]: c for c in formulario_para_embutir("ap")["schema"]["fields"]}
        self.assertEqual((campos["peso_inicial"]["type"], campos["peso_inicial"]["config"]),
                         ("number", {"passo": "0.01"}))
