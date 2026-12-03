"""Testes da condição por atributo da FK (`mostrar_se.via`) — models de testes_pci."""

from django.core.exceptions import ValidationError
from django.test import TestCase

from formulario_pci import regras
from formulario_pci.models import Formulario, FormularioCampo, FormularioInline, FormularioInlineCampo
from formulario_pci.schema import campos_e_inlines, schema_do_formulario
from testes_pci.models import ItemSaida, Mercadoria, Saida, Unidade


def via(campo, valores, caminho="unidade__sigla"):
    return {"campo": campo, "via": caminho, "valores": valores}


class NormalizarViaTests(TestCase):
    def test_via_e_mantido_e_aparado(self):
        r = regras.normalizar_mostrar_se("peso", {"campo": "m", "valores": ["kg"], "via": " unidade__sigla "})
        self.assertEqual(r, via("m", ["kg"]))

    def test_sem_via_continua_igual(self):
        self.assertEqual(regras.normalizar_mostrar_se("peso", {"campo": "m", "valores": [1]}), {"campo": "m", "valores": [1]})

    def test_via_invalido(self):
        for invalido in ("", "  ", 3, None, ["a"]):
            with self.subTest(via=invalido):
                with self.assertRaises(regras.ErroRegra) as ctx:
                    regras.normalizar_mostrar_se("peso", {"campo": "m", "valores": ["kg"], "via": invalido})
                self.assertEqual((ctx.exception.campo, ctx.exception.atributo), ("peso", "mostrar_se"))


class ValidarViaTests(TestCase):
    def test_caminhos_validos(self):
        regras.validar_via(Mercadoria, "nome")
        regras.validar_via(Mercadoria, "unidade__sigla")
        regras.validar_via(ItemSaida, "mercadoria__unidade__sigla")  # 2 saltos
        regras.validar_via(ItemSaida, "mercadoria__unidade")  # a própria FK (compara o pk)

    def test_caminhos_invalidos(self):
        casos = {
            "nao_existe": "não existe",
            "unidade__nao_existe": "não existe",
            "mercadoria__nome__x": "não é uma relação",
            "mercadoria__unidade__sigla__x": "mais de 2 saltos",
        }
        for caminho, trecho in casos.items():
            with self.subTest(via=caminho):
                with self.assertRaises(ValueError) as ctx:
                    regras.validar_via(ItemSaida, caminho)
                self.assertIn(trecho, str(ctx.exception))

    def test_relacao_reversa_nao_vale(self):
        with self.assertRaises(ValueError):
            regras.validar_via(Unidade, "mercadoria__nome")


def criar_formulario_de_saida(**kwargs):
    """Linhas com qtde/peso/litros condicionados à sigla da unidade da mercadoria; mestre com aviso por tipo."""
    formulario = Formulario.objects.create(
        slug="saida", nome="Saída", auto_model="testes_pci.Saida", publica=True,
        campos_auto=["destaque", "aviso"], **kwargs,
    )
    inline = FormularioInline.objects.create(
        formulario=formulario, relacao="itens", label="Itens",
        campos_auto=["mercadoria", "qtde", "peso", "litros"],
    )
    FormularioCampo.objects.create(formulario=formulario, nome="aviso", mostrar_se=via("destaque", ["kg"]))
    FormularioInlineCampo.objects.create(inline=inline, nome="qtde", mostrar_se=via("mercadoria", ["un", "cx"]))
    FormularioInlineCampo.objects.create(inline=inline, nome="peso", mostrar_se=via("mercadoria", ["kg", "g"]))
    FormularioInlineCampo.objects.create(inline=inline, nome="litros", mostrar_se=via("mercadoria", ["l"]))
    return formulario, inline


def criar_mercadorias():
    unidades = {s: Unidade.objects.create(sigla=s) for s in ("un", "kg", "l", "m")}
    return {
        "arroz": Mercadoria.objects.create(nome="Arroz", unidade=unidades["kg"]),
        "caneta": Mercadoria.objects.create(nome="Caneta", unidade=unidades["un"]),
        "leite": Mercadoria.objects.create(nome="Leite", unidade=unidades["l"]),
        "fita": Mercadoria.objects.create(nome="Fita", unidade=unidades["m"]),  # sigla fora do mapa
        "sem": Mercadoria.objects.create(nome="Sem unidade"),
    }


class SchemaViaTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.formulario, cls.inline = criar_formulario_de_saida()

    def test_schema_leva_via_e_atributos_da_fk(self):
        schema = schema_do_formulario(self.formulario)
        mestre = {c["name"]: c for c in schema["fields"]}
        self.assertEqual(mestre["aviso"]["mostrarSe"], via("destaque", ["kg"]))
        self.assertEqual(mestre["destaque"]["fk"]["atributos"], ["unidade__sigla"])
        linha = {c["name"]: c for c in schema["nested"][0]["fields"]}
        self.assertEqual(linha["peso"]["mostrarSe"], via("mercadoria", ["kg", "g"]))
        self.assertEqual(linha["mercadoria"]["fk"]["atributos"], ["unidade__sigla"])
        self.assertNotIn("atributos", linha["mercadoria"]["fk"].get("endpoint", ""))

    def test_campo_sem_condicao_via_nao_ganha_atributos(self):
        FormularioInlineCampo.objects.filter(inline=self.inline).delete()
        linha = {c["name"]: c for c in schema_do_formulario(self.formulario)["nested"][0]["fields"]}
        self.assertNotIn("atributos", linha["mercadoria"]["fk"])

    def test_varias_vias_no_mesmo_campo_vao_ordenadas_e_sem_repeticao(self):
        FormularioInlineCampo.objects.filter(inline=self.inline, nome="litros").update(
            mostrar_se=via("mercadoria", ["l"], "unidade__tipo"),
        )
        linha = {c["name"]: c for c in schema_do_formulario(self.formulario)["nested"][0]["fields"]}
        self.assertEqual(linha["mercadoria"]["fk"]["atributos"], ["unidade__sigla", "unidade__tipo"])

    def test_via_em_campo_que_nao_e_fk_e_recusado(self):
        FormularioInlineCampo.objects.filter(inline=self.inline, nome="litros").update(
            mostrar_se=via("qtde", ["1"], "sigla"),
        )
        with self.assertRaises(regras.ErroRegra) as ctx:
            campos_e_inlines(self.formulario)
        self.assertIn("chave estrangeira", ctx.exception.mensagem)

    def test_via_que_nao_resolve_e_recusado(self):
        FormularioInlineCampo.objects.filter(inline=self.inline, nome="litros").update(
            mostrar_se=via("mercadoria", ["l"], "unidade__nao_existe"),
        )
        with self.assertRaises(regras.ErroRegra):
            campos_e_inlines(self.formulario)

    def test_admin_valida_via(self):
        campo = FormularioInlineCampo(inline=self.inline, nome="litros", mostrar_se=via("mercadoria", ["l"], "x__y"))
        with self.assertRaises(ValidationError) as ctx:
            campo.full_clean()
        self.assertIn("mostrar_se", ctx.exception.message_dict)


class OpcoesViaTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.formulario, cls.inline = criar_formulario_de_saida()
        cls.m = criar_mercadorias()

    def opcoes(self, campo="itens.mercadoria", **params):
        resposta = self.client.get(f"/api/formularios/saida/opcoes/{campo}/", params)
        self.assertEqual(resposta.status_code, 200)
        return resposta.json()["opcoes"]

    def test_opcoes_trazem_so_os_atributos_do_schema(self):
        por_rotulo = {o["label"]: o for o in self.opcoes()}
        self.assertEqual(por_rotulo["Arroz"]["atributos"], {"unidade__sigla": "kg"})
        self.assertEqual(por_rotulo["Caneta"]["atributos"], {"unidade__sigla": "un"})
        self.assertEqual(por_rotulo["Sem unidade"]["atributos"], {"unidade__sigla": None})
        self.assertEqual(set(por_rotulo["Arroz"]), {"value", "label", "atributos"})

    def test_ids_tambem_trazem_atributos(self):
        opcoes = self.opcoes(ids=str(self.m["leite"].pk))
        self.assertEqual([o["atributos"] for o in opcoes], [{"unidade__sigla": "l"}])

    def test_campo_sem_via_responde_como_antes(self):
        FormularioInlineCampo.objects.filter(inline=self.inline).delete()
        FormularioCampo.objects.filter(formulario=self.formulario).delete()
        self.assertTrue(all(set(o) == {"value", "label"} for o in self.opcoes()))

    def test_atributos_em_consulta_unica(self):
        # formulário, inlines, campos da linha, opções e UMA de atributos.
        with self.assertNumQueries(5):
            self.client.get("/api/formularios/saida/opcoes/itens.mercadoria/")
        # Mais opções não aumentam a conta (sem N+1).
        unidade = Unidade.objects.get(sigla="kg")
        for i in range(20):
            Mercadoria.objects.create(nome=f"X{i}", unidade=unidade)
        with self.assertNumQueries(5):
            self.client.get("/api/formularios/saida/opcoes/itens.mercadoria/")

    def test_mestre_tambem_serve_atributos(self):
        opcoes = self.opcoes("destaque")
        self.assertEqual({o["label"]: o["atributos"]["unidade__sigla"] for o in opcoes}["Arroz"], "kg")


class GravacaoViaTests(TestCase):
    URL = "/api/formularios/saida/submit/"

    @classmethod
    def setUpTestData(cls):
        cls.formulario, cls.inline = criar_formulario_de_saida(permite_edicao=True)
        cls.m = criar_mercadorias()

    def enviar(self, itens, **mestre):
        return self.client.post(self.URL, {"itens": itens, **mestre}, content_type="application/json")

    def linha(self, mercadoria, **valores):
        return {"mercadoria": self.m[mercadoria].pk, "qtde": 0, **valores}

    def test_cada_unidade_grava_so_o_campo_dela(self):
        resposta = self.enviar([
            self.linha("caneta", qtde=3, peso="9", litros="9"),
            self.linha("arroz", qtde=7, peso="5kg", litros="9"),
            self.linha("leite", qtde=7, peso="9", litros="2L"),
        ])
        self.assertEqual(resposta.status_code, 201, resposta.content)
        itens = {i.mercadoria.nome: i for i in ItemSaida.objects.select_related("mercadoria")}
        self.assertEqual((itens["Caneta"].qtde, itens["Caneta"].peso, itens["Caneta"].litros), (3, None, None))
        self.assertEqual((itens["Arroz"].qtde, itens["Arroz"].peso, itens["Arroz"].litros), (0, "5kg", None))
        self.assertEqual((itens["Leite"].qtde, itens["Leite"].peso, itens["Leite"].litros), (0, None, "2L"))

    def test_unidade_fora_do_mapa_ou_ausente_limpa_os_tres(self):
        resposta = self.enviar([self.linha("fita", qtde=4, peso="1", litros="1"), self.linha("sem", qtde=4, peso="1")])
        self.assertEqual(resposta.status_code, 201, resposta.content)
        for item in ItemSaida.objects.all():
            self.assertEqual((item.qtde, item.peso, item.litros), (0, None, None))

    def test_mercadoria_inexistente_e_recusada_pelo_serializer_nao_pela_regra(self):
        resposta = self.enviar([{"mercadoria": 99999, "qtde": 1, "peso": "1"}])
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("mercadoria", resposta.json()["itens"][0])

    def test_atributo_que_mudou_no_banco_vale_o_atual(self):
        Mercadoria.objects.filter(pk=self.m["caneta"].pk).update(unidade=Unidade.objects.get(sigla="kg"))
        self.enviar([self.linha("caneta", qtde=3, peso="2kg")])
        item = ItemSaida.objects.get()
        self.assertEqual((item.qtde, item.peso), (0, "2kg"))

    def test_mestre_condicionado_por_atributo(self):
        self.enviar([self.linha("caneta")], destaque=self.m["arroz"].pk, aviso="mostra")
        self.enviar([self.linha("caneta")], destaque=self.m["caneta"].pk, aviso="some")
        self.assertEqual(sorted(Saida.objects.values_list("aviso", flat=True)), ["", "mostra"])

    def test_linhas_em_lote_usam_uma_consulta_de_atributos(self):
        linhas = [self.linha("arroz", peso="1") for _ in range(10)]
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        with CaptureQueriesContext(connection) as com_10:
            self.enviar(linhas)
        ItemSaida.objects.all().delete()
        with CaptureQueriesContext(connection) as com_1:
            self.enviar(linhas[:1])
        def consultas_de_atributos(captura):
            return [q for q in captura.captured_queries if "JOIN" in q["sql"] and "testes_pci_unidade" in q["sql"]]

        # 10 linhas ou 1: sempre a mesma quantidade de consultas de atributos.
        self.assertEqual(len(consultas_de_atributos(com_10)), len(consultas_de_atributos(com_1)))
        self.assertEqual(len(consultas_de_atributos(com_1)), 1)

    def test_edicao_recalcula_pela_unidade_atual(self):
        self.client.force_login(__import__("django.contrib.auth", fromlist=["x"]).get_user_model().objects.create_user("ana", password="x"))
        self.enviar([self.linha("arroz", peso="1kg")])
        saida = Saida.objects.get()
        item = saida.itens.get()
        resposta = self.client.put(
            f"/api/formularios/saida/registro/{saida.pk}/",
            {"itens": [{"id": item.pk, "mercadoria": self.m["leite"].pk, "qtde": 5, "peso": "1kg", "litros": "3L"}]},
            content_type="application/json",
        )
        self.assertEqual(resposta.status_code, 200, resposta.content)
        item.refresh_from_db()
        self.assertEqual((item.qtde, item.peso, item.litros), (0, None, "3L"))


class AtributosDeTests(TestCase):
    def test_resolver_vias_ignora_pks_invalidos_e_inexistentes(self):
        m = criar_mercadorias()
        r = regras.resolver_vias(Mercadoria, [m["arroz"].pk, "abc", None, "", [1], {"a": 1}, 99999], ["unidade__sigla"])
        self.assertEqual(r, {str(m["arroz"].pk): {"unidade__sigla": "kg"}})

    def test_pk_como_texto_e_numero_dao_o_mesmo_resultado(self):
        m = criar_mercadorias()
        r = regras.resolver_vias(Mercadoria, [str(m["leite"].pk)], ["unidade__sigla"])
        self.assertEqual(r[str(m["leite"].pk)], {"unidade__sigla": "l"})
