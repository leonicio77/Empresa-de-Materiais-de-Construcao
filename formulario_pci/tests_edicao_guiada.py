"""
Edição guiada: campo só leitura, inline de linhas fixas, opções por
configuração (config.opcoes) e valores iniciais da edição
(@register_edit_initial). Models de testes_pci.
"""

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase

from formulario_pci import registry
from formulario_pci.models import Formulario, FormularioCampo, FormularioInline, FormularioInlineCampo
from formulario_pci.registry import register_edit_handler, register_edit_initial, register_form_handler
from formulario_pci.schema import schema_do_formulario
from testes_pci.models import Apontamento, ItemPedido, Pedido, Produto


def _campo(schema, nome):
    return next(c for c in schema["fields"] if c["name"] == nome)


class _Base(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", password="x")
        cls.arroz = Produto.objects.create(nome="Arroz")
        cls.feijao = Produto.objects.create(nome="Feijão")
        cls.pedido = Pedido.objects.create(cliente="Ana", observacao="original")
        cls.i1 = ItemPedido.objects.create(pedido=cls.pedido, produto=cls.arroz, quantidade=2)
        cls.i2 = ItemPedido.objects.create(pedido=cls.pedido, produto=cls.feijao, quantidade=1)

    def setUp(self):
        self.client.force_login(self.usuario)

    def put(self, slug, pk, dados):
        return self.client.put(f"/api/formularios/{slug}/registro/{pk}/", dados, content_type="application/json")


class SomenteLeituraTests(_Base):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.formulario = Formulario.objects.create(
            slug="pedido", nome="Pedido", auto_model="testes_pci.Pedido", permite_edicao=True,
        )
        FormularioCampo.objects.create(formulario=cls.formulario, nome="cliente", somente_leitura=True)
        inline = FormularioInline.objects.create(formulario=cls.formulario, relacao="itens", label="Itens")
        FormularioInlineCampo.objects.create(inline=inline, nome="produto", somente_leitura=True)

    def test_schema_marca_so_leitura_e_nao_obrigatorio(self):
        schema = schema_do_formulario(self.formulario)
        cliente = _campo(schema, "cliente")
        self.assertTrue(cliente["readonly"])
        self.assertTrue(cliente["somenteLeitura"])
        self.assertFalse(cliente["required"])
        produto = next(c for c in schema["nested"][0]["fields"] if c["name"] == "produto")
        self.assertTrue(produto["readonly"])

    def test_edicao_ignora_o_valor_enviado_no_mestre_e_nas_linhas(self):
        resposta = self.put("pedido", self.pedido.pk, {
            "cliente": "Outro", "observacao": "nova",
            "itens": [{"id": self.i1.pk, "produto": self.feijao.pk, "quantidade": 7}],
        })
        self.assertEqual(resposta.status_code, 200, resposta.content)
        self.pedido.refresh_from_db()
        self.i1.refresh_from_db()
        self.assertEqual((self.pedido.cliente, self.pedido.observacao), ("Ana", "nova"))
        self.assertEqual((self.i1.produto_id, self.i1.quantidade), (self.arroz.pk, 7))

    def test_handler_nao_recebe_campo_so_leitura(self):
        recebidos = {}

        @register_form_handler("ped_ro")
        def _criar(dados, request):
            return {}

        @register_edit_handler("ped_ro")
        def _editar(instancia, dados, removidos, request):
            recebidos.update(dados)
            return {"id": instancia.pk}

        self.addCleanup(registry._handlers.pop, "ped_ro", None)
        self.addCleanup(registry._handlers_edicao.pop, "ped_ro", None)
        Formulario.objects.filter(pk=self.formulario.pk).update(handler="ped_ro")
        resposta = self.put("pedido", self.pedido.pk, {
            "cliente": "Outro", "observacao": "x",
            "itens": [{"id": self.i1.pk, "produto": self.feijao.pk, "quantidade": 3}],
        })
        self.assertEqual(resposta.status_code, 200, resposta.content)
        self.assertNotIn("cliente", recebidos)
        self.assertEqual(recebidos["itens"], [{"id": self.i1.pk, "quantidade": 3}])

    def test_so_leitura_obrigatorio_recusado(self):
        campo = FormularioCampo(formulario=self.formulario, nome="observacao", somente_leitura=True, obrigatorio=True)
        with self.assertRaises(ValidationError) as ctx:
            campo.full_clean()
        self.assertIn("obrigatorio", ctx.exception.message_dict)

    def test_so_leitura_obrigatorio_recusado_no_inline(self):
        inline = self.formulario.inlines.get()
        campo = FormularioInlineCampo(inline=inline, nome="quantidade", somente_leitura=True, obrigatorio=True)
        with self.assertRaises(ValidationError):
            campo.full_clean()


class SomenteLeituraNaCriacaoTests(_Base):
    def test_criacao_ignora_o_valor_enviado(self):
        formulario = Formulario.objects.create(slug="pedido-novo", nome="Pedido", auto_model="testes_pci.Pedido")
        FormularioCampo.objects.create(formulario=formulario, nome="observacao", somente_leitura=True)
        resposta = self.client.post(
            "/api/formularios/pedido-novo/submit/", {"cliente": "Bia", "observacao": "intrusa"},
            content_type="application/json",
        )
        self.assertEqual(resposta.status_code, 201, resposta.content)
        self.assertEqual(Pedido.objects.get(pk=resposta.json()["id"]).observacao, "")


class LinhasFixasTests(_Base):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.formulario = Formulario.objects.create(
            slug="pedido", nome="Pedido", auto_model="testes_pci.Pedido", permite_edicao=True,
        )
        FormularioInline.objects.create(formulario=cls.formulario, relacao="itens", label="Itens", linhas_fixas=True)
        cls.outro = Pedido.objects.create(cliente="Bia")
        cls.alheio = ItemPedido.objects.create(pedido=cls.outro, produto=cls.arroz, quantidade=9)

    def test_schema_leva_fixas(self):
        self.assertTrue(schema_do_formulario(self.formulario)["nested"][0]["fixas"])

    def test_atualiza_linhas_existentes(self):
        resposta = self.put("pedido", self.pedido.pk, {
            "cliente": "Ana", "itens": [{"id": self.i1.pk, "produto": self.arroz.pk, "quantidade": 4}],
        })
        self.assertEqual(resposta.status_code, 200, resposta.content)
        self.i1.refresh_from_db()
        self.assertEqual(self.i1.quantidade, 4)
        self.assertEqual(self.pedido.itens.count(), 2)  # a ausente fica

    def test_recusa_linha_nova(self):
        resposta = self.put("pedido", self.pedido.pk, {
            "cliente": "Ana", "itens": [{"produto": self.arroz.pk, "quantidade": 1}],
        })
        self.assertEqual(resposta.status_code, 400)
        self.assertEqual(resposta.json()["itens"], [
            "As linhas deste formulário não podem ser incluídas nem removidas.",
        ])
        self.assertEqual(self.pedido.itens.count(), 2)

    def test_recusa_removidos(self):
        resposta = self.put("pedido", self.pedido.pk, {"cliente": "Ana", "_removidos": {"itens": [self.i2.pk]}})
        self.assertEqual(resposta.status_code, 400)
        self.assertTrue(ItemPedido.objects.filter(pk=self.i2.pk).exists())

    def test_recusa_linha_de_outro_registro(self):
        resposta = self.put("pedido", self.pedido.pk, {
            "cliente": "Ana", "itens": [{"id": self.alheio.pk, "produto": self.arroz.pk, "quantidade": 1}],
        })
        self.assertEqual(resposta.status_code, 400)
        self.alheio.refresh_from_db()
        self.assertEqual(self.alheio.quantidade, 9)

    def test_linhas_fixas_exige_edicao(self):
        formulario = Formulario.objects.create(slug="so-criacao", nome="X", auto_model="testes_pci.Pedido")
        inline = FormularioInline(formulario=formulario, relacao="itens", label="Itens", linhas_fixas=True)
        with self.assertRaises(ValidationError) as ctx:
            inline.full_clean()
        self.assertIn("linhas_fixas", ctx.exception.message_dict)


class OpcoesTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", password="x")
        cls.formulario = Formulario.objects.create(
            slug="apontamento", nome="Apontamento", auto_model="testes_pci.Apontamento",
            campos_auto=["turno", "motivo", "codigo", "peso_inicial", "peso_final"],
        )

    def setUp(self):
        self.client.force_login(self.usuario)

    def configurar(self, nome, opcoes):
        campo = FormularioCampo(formulario=self.formulario, nome=nome, config={"opcoes": opcoes})
        campo.full_clean()
        campo.save()
        return campo

    def enviar(self, **extra):
        dados = {"turno": "A", "codigo": "X1", "peso_inicial": "1", "peso_final": "2", **extra}
        return self.client.post("/api/formularios/apontamento/submit/", dados, content_type="application/json")

    def test_subconjunto_dos_choices_com_rotulo_proprio(self):
        self.configurar("turno", [{"value": "B", "label": "Só tarde"}])
        turno = _campo(schema_do_formulario(self.formulario), "turno")
        self.assertEqual(turno["type"], "picker")
        self.assertEqual(turno["options"], [{"value": "B", "label": "Só tarde"}])
        self.assertNotIn("opcoes", turno["config"])

    def test_rotulo_padrao_vem_do_model(self):
        self.configurar("turno", [{"value": "A"}])
        self.assertEqual(
            _campo(schema_do_formulario(self.formulario), "turno")["options"], [{"value": "A", "label": "Manhã"}],
        )

    def test_valor_fora_dos_choices_recusado_na_configuracao(self):
        with self.assertRaises(ValidationError) as ctx:
            self.configurar("turno", [{"value": "Z"}])
        self.assertIn("config", ctx.exception.message_dict)

    def test_texto_sem_choices_vira_picker(self):
        self.configurar("motivo", [{"value": "quebra", "label": "Quebra"}, {"value": "falta"}])
        motivo = _campo(schema_do_formulario(self.formulario), "motivo")
        self.assertEqual(motivo["type"], "picker")
        self.assertEqual(motivo["options"], [
            {"value": "quebra", "label": "Quebra"}, {"value": "falta", "label": "falta"},
        ])

    def test_tipo_sem_choices_nem_texto_recusado(self):
        with self.assertRaises(ValidationError) as ctx:
            self.configurar("peso_inicial", [{"value": "1"}])
        self.assertIn("config", ctx.exception.message_dict)

    def test_formato_invalido_recusado(self):
        for opcoes in ([], "A", [{"label": "sem valor"}], [{"value": "A"}, {"value": "A"}]):
            with self.subTest(opcoes=opcoes), self.assertRaises(ValidationError):
                self.configurar("turno", opcoes)

    def test_envio_dentro_das_opcoes(self):
        self.configurar("turno", [{"value": "B"}])
        self.configurar("motivo", [{"value": "quebra"}])
        resposta = self.enviar(turno="B", motivo="quebra")
        self.assertEqual(resposta.status_code, 201, resposta.content)
        self.assertEqual(Apontamento.objects.get().motivo, "quebra")

    def test_envio_fora_das_opcoes_recusado(self):
        self.configurar("turno", [{"value": "B"}])
        self.configurar("motivo", [{"value": "quebra"}])
        resposta = self.enviar(turno="A", motivo="outro")
        self.assertEqual(resposta.status_code, 400)
        self.assertEqual(resposta.json()["turno"], ["Escolha uma opção válida."])
        self.assertEqual(resposta.json()["motivo"], ["Escolha uma opção válida."])
        self.assertFalse(Apontamento.objects.exists())

    def test_vazio_segue_a_obrigatoriedade(self):
        self.configurar("motivo", [{"value": "quebra"}])
        self.assertEqual(self.enviar(motivo="").status_code, 201)


class ValoresIniciaisTests(_Base):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        Formulario.objects.create(slug="pedido", nome="Pedido", auto_model="testes_pci.Pedido", permite_edicao=True)
        FormularioInline.objects.create(
            formulario=Formulario.objects.get(slug="pedido"), relacao="itens", label="Itens",
        )

    def registrar(self, fn):
        register_edit_initial("pedido")(fn)
        self.addCleanup(registry._ajustes_iniciais.pop, "pedido", None)

    def get(self):
        return self.client.get(f"/api/formularios/pedido/registro/{self.pedido.pk}/")

    def test_ajuste_aplicado_no_get(self):
        vistos = {}

        def sugerir(dados, instancia, request):
            vistos["instancia"], vistos["usuario"] = instancia, request.user
            for linha in dados["itens"]:
                linha["quantidade"] = 10
            dados["observacao"] = "sugerida"
            return dados

        self.registrar(sugerir)
        corpo = self.get().json()
        self.assertEqual(corpo["observacao"], "sugerida")
        self.assertEqual([linha["quantidade"] for linha in corpo["itens"]], [10, 10])
        self.assertEqual(vistos["instancia"], self.pedido)
        self.assertEqual(vistos["usuario"], self.usuario)
        self.i1.refresh_from_db()
        self.assertEqual(self.i1.quantidade, 2)  # GET não grava

    def test_ajuste_com_erro_devolve_os_dados_sem_ajuste(self):
        def quebrado(dados, instancia, request):
            dados["observacao"] = "parcial"
            raise RuntimeError("falhou")

        self.registrar(quebrado)
        with self.assertLogs("formulario_pci.gravacao", "ERROR"):
            resposta = self.get()
        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.json()["observacao"], "original")

    def test_ajuste_que_nao_devolve_dict_e_ignorado(self):
        self.registrar(lambda dados, instancia, request: None)
        with self.assertLogs("formulario_pci.gravacao", "ERROR"):
            self.assertEqual(self.get().json()["observacao"], "original")
