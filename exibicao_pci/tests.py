"""
Testes do exibicao_pci. Rode com:
    python manage_testes.py test exibicao_pci
"""

from datetime import date, datetime
import contextlib
import sys
import types
from decimal import Decimal
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from exibicao_pci import consulta, registry
from exibicao_pci.models import Exibicao, ExibicaoColuna
from exibicao_pci.schema import ExibicaoIndisponivel, exibicao_para_embutir, prefixo_api
from testes_pci.models import Fornecedor, Lancamento, Responsavel

URL = "/api/exibicoes/lancamentos/dados/"
URL_CSV = "/api/exibicoes/lancamentos/exportar/"


class Base(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x")
        cls.acme = Fornecedor.objects.create(nome="Acme", cnpj="11222333000181")
        cls.beta = Fornecedor.objects.create(nome="Beta")
        chefe = Responsavel.objects.create(nome="Chefe", senha="segredo")
        quando = timezone.make_aware(datetime(2026, 3, 10, 14, 30))
        cls.l1 = Lancamento.objects.create(
            descricao="Parafusos", fornecedor=cls.acme, responsavel=chefe, situacao="A",
            valor=Decimal("10.50"), quantidade=3, vencimento=date(2026, 3, 1), criado_em=quando, conferido=True,
        )
        cls.l2 = Lancamento.objects.create(
            descricao="Porcas", fornecedor=cls.beta, situacao="P",
            valor=Decimal("4.25"), quantidade=10, vencimento=date(2026, 4, 1), criado_em=quando,
        )
        cls.l3 = Lancamento.objects.create(
            descricao="Arruelas", situacao="A", valor=Decimal("100.00"), quantidade=1, criado_em=quando,
        )
        cls.exibicao = Exibicao.objects.create(
            slug="lancamentos", nome="Lançamentos", auto_model="testes_pci.Lancamento",
            campos_auto=["descricao", "fornecedor", "fornecedor__cnpj", "situacao", "valor", "quantidade",
                         "vencimento", "criado_em", "conferido"],
            paginacao=2, permite_exportar=True,
        )

    def setUp(self):
        self.client.force_login(self.usuario)

    def coluna(self, nome, **campos):
        return ExibicaoColuna.objects.create(exibicao=self.exibicao, nome=nome, **campos)

    def dados(self, **params):
        response = self.client.get(URL, params)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()


class SchemaTests(Base):
    def test_busca_qrcode_so_com_busca(self):
        self.assertFalse(exibicao_para_embutir("lancamentos")["schema"]["busca_qrcode"])
        Exibicao.objects.filter(slug="lancamentos").update(busca_qrcode=True)
        self.assertTrue(exibicao_para_embutir("lancamentos")["schema"]["busca_qrcode"])
        Exibicao.objects.filter(slug="lancamentos").update(busca=False)
        self.assertFalse(exibicao_para_embutir("lancamentos")["schema"]["busca_qrcode"])

    def test_introspeccao_infere_tipos_e_rotulos(self):
        schema = exibicao_para_embutir("lancamentos")["schema"]
        tipos = {c["name"]: c["tipo"] for c in schema["colunas"]}
        self.assertEqual(tipos, {
            "descricao": "texto", "fornecedor": "relacao", "fornecedor__cnpj": "texto", "situacao": "escolha",
            "valor": "decimal", "quantidade": "numero", "vencimento": "data", "criado_em": "datahora",
            "conferido": "booleano",
        })
        porNome = {c["name"]: c for c in schema["colunas"]}
        self.assertEqual(porNome["fornecedor__cnpj"]["label"], "Fornecedor › Cnpj")
        self.assertEqual(porNome["valor"]["config"], {"casas": 2})
        self.assertEqual(porNome["situacao"]["opcoes"], [{"value": "A", "label": "Aberto"}, {"value": "P", "label": "Pago"}])
        self.assertFalse(porNome["fornecedor"]["ordenavel"])
        self.assertTrue(porNome["descricao"]["buscavel"])
        self.assertFalse(porNome["valor"]["buscavel"])
        self.assertEqual(schema["campo_id"], "id")
        self.assertTrue(schema["busca"])

    def test_embutido_nao_vaza_configuracao_do_servidor(self):
        embutida = exibicao_para_embutir("lancamentos")
        self.assertEqual(set(embutida), {"slug", "nome", "schema", "dados_url", "exportar_url"})
        self.assertEqual(embutida["dados_url"], URL)
        self.assertEqual(embutida["exportar_url"], URL_CSV)
        self.assertNotIn("auto_model", str(embutida))
        for coluna in embutida["schema"]["colunas"]:
            self.assertNotIn("_field", coluna)

    def test_sem_campos_auto_lista_os_campos_concretos_sem_pk_e_m2m(self):
        Exibicao.objects.filter(pk=self.exibicao.pk).update(campos_auto=[])
        nomes = [c["name"] for c in exibicao_para_embutir("lancamentos")["schema"]["colunas"]]
        self.assertEqual(nomes[:3], ["descricao", "fornecedor", "responsavel"])
        self.assertNotIn("id", nomes)
        self.assertNotIn("tags", nomes)

    def test_overrides_de_coluna(self):
        self.coluna("valor", tipo="moeda", label="Valor (R$)", ordem=1, totalizar="soma", filtravel=True)
        self.coluna("descricao", ordem=2)
        self.coluna("conferido", visivel=False)
        colunas = exibicao_para_embutir("lancamentos")["schema"]["colunas"]
        self.assertEqual([c["name"] for c in colunas][-2:], ["valor", "descricao"])
        self.assertNotIn("conferido", [c["name"] for c in colunas])
        valor = colunas[-2]
        self.assertEqual((valor["tipo"], valor["label"], valor["totalizar"], valor["filtro"]), ("moeda", "Valor (R$)", "soma", "numero"))

    def test_indisponivel(self):
        with self.assertRaises(ExibicaoIndisponivel):
            exibicao_para_embutir("nao-existe")
        with self.assertRaisesMessage(ExibicaoIndisponivel, "não é pública"):
            exibicao_para_embutir("lancamentos", exigir_publico=True)
        Exibicao.objects.filter(pk=self.exibicao.pk).update(auto_model="testes_pci.Responsavel")
        with self.assertRaisesMessage(ExibicaoIndisponivel, "indisponível"):
            exibicao_para_embutir("lancamentos")

    def test_prefixo_api(self):
        self.assertEqual(prefixo_api(), "/api/exibicoes/")


class ValidacaoTests(Base):
    def test_model_fora_da_whitelist(self):
        exibicao = Exibicao(slug="x", nome="X", auto_model="testes_pci.Responsavel")
        with self.assertRaisesMessage(ValidationError, "whitelist"):
            exibicao.full_clean()

    def test_caminho_atravessando_model_fora_da_whitelist(self):
        exibicao = Exibicao(slug="x", nome="X", auto_model="testes_pci.Lancamento", campos_auto=["responsavel__senha"])
        with self.assertRaisesMessage(ValidationError, "whitelist"):
            exibicao.full_clean()

    def test_campos_invalidos(self):
        for campos in (["nao_existe"], ["tags"], ["descricao__x"]):
            exibicao = Exibicao(slug="x", nome="X", auto_model="testes_pci.Lancamento", campos_auto=campos)
            with self.subTest(campos=campos), self.assertRaises(ValidationError):
                exibicao.full_clean()

    def test_filtros_fixos_invalidos(self):
        exibicao = Exibicao(slug="x", nome="X", auto_model="testes_pci.Lancamento", filtros=[{"campo": "nao_existe", "valor": 1}])
        with self.assertRaisesMessage(ValidationError, "nao_existe"):
            exibicao.full_clean()

    def test_ordenacao_padrao_precisa_ser_ordenavel(self):
        self.exibicao.ordenar_por = "-fornecedor"
        with self.assertRaises(ValidationError):
            self.exibicao.full_clean()
        self.exibicao.ordenar_por = "-valor"
        self.exibicao.full_clean()

    def test_override_inconsistente(self):
        casos = [
            ExibicaoColuna(exibicao=self.exibicao, nome="valor", buscavel=True),
            ExibicaoColuna(exibicao=self.exibicao, nome="fornecedor", filtravel=True),
            ExibicaoColuna(exibicao=self.exibicao, nome="descricao", totalizar="soma"),
            ExibicaoColuna(exibicao=self.exibicao, nome="nao_e_coluna"),
        ]
        for coluna in casos:
            with self.subTest(nome=coluna.nome), self.assertRaises(ValidationError):
                coluna.full_clean()
        ExibicaoColuna(exibicao=self.exibicao, nome="descricao", totalizar="contagem").full_clean()
        ExibicaoColuna(exibicao=self.exibicao, nome="vencimento", totalizar="max", filtravel=True).full_clean()


class DadosTests(Base):
    def test_acesso(self):
        self.client.logout()
        self.assertEqual(self.client.get(URL).status_code, 401)
        Exibicao.objects.filter(pk=self.exibicao.pk).update(publica=True)
        self.assertEqual(self.client.get(URL).status_code, 200)
        self.assertEqual(self.client.get("/api/exibicoes/nao-existe/dados/").status_code, 404)
        Exibicao.objects.filter(pk=self.exibicao.pk).update(ativo=False)
        self.assertEqual(self.client.get(URL).status_code, 404)

    def test_pagina_e_serializacao(self):
        dados = self.dados()
        self.assertEqual((dados["total"], dados["pagina"], dados["total_paginas"]), (3, 1, 2))
        self.assertEqual(dados["ordenar"], "")
        linha = dados["linhas"][0]
        self.assertEqual(linha, {
            "id": self.l1.pk, "descricao": "Parafusos", "fornecedor": "Acme", "fornecedor__cnpj": "11222333000181",
            "situacao": "Aberto", "valor": "10.50", "quantidade": 3, "vencimento": "2026-03-01",
            "criado_em": timezone.localtime(self.l1.criado_em).isoformat(), "conferido": True,
        })
        # FK vazia: a coluna e o caminho através dela ficam nulos.
        self.assertEqual(self.dados(pagina=2)["linhas"][0]["fornecedor__cnpj"], None)

    def test_pagina_fora_do_intervalo_vai_para_a_ultima(self):
        self.assertEqual(self.dados(pagina=99)["pagina"], 2)
        self.assertEqual(self.dados(pagina="abc")["pagina"], 1)

    @override_settings(EXIBICAO_PCI_MAX_PAGINACAO=1)
    def test_paginacao_tem_teto(self):
        self.assertEqual(len(self.dados()["linhas"]), 1)

    def test_sem_n_mais_1(self):
        Exibicao.objects.filter(pk=self.exibicao.pk).update(paginacao=50)

        def consultas():
            with CaptureQueriesContext(connection) as capturadas:
                self.client.get(URL)
            return len(capturadas)

        antes = consultas()
        for i in range(5):
            fornecedor = Fornecedor.objects.create(nome=f"F{i}")
            Lancamento.objects.create(descricao=f"L{i}", fornecedor=fornecedor, valor=1, criado_em=timezone.now())
        self.assertEqual(consultas(), antes)

    def test_busca_so_nas_colunas_buscaveis(self):
        self.assertEqual([l["descricao"] for l in self.dados(busca="por")["linhas"]], ["Porcas"])
        self.assertEqual(self.dados(busca="1222333")["total"], 1)  # fornecedor__cnpj é texto
        self.assertEqual(self.dados(busca="10.50")["total"], 0)  # valor não é buscável

    def test_busca_desligada(self):
        Exibicao.objects.filter(pk=self.exibicao.pk).update(busca=False)
        self.assertEqual(self.dados(busca="por")["total"], 3)

    def test_ordenacao(self):
        self.assertEqual([l["descricao"] for l in self.dados(ordenar="descricao")["linhas"]], ["Arruelas", "Parafusos"])
        self.assertEqual(self.dados(ordenar="-valor")["linhas"][0]["descricao"], "Arruelas")
        self.assertEqual(self.dados(ordenar="-valor")["ordenar"], "-valor")

    def test_ordenacao_invalida_e_ignorada(self):
        for pedido in ("responsavel__senha", "fornecedor", "-nao_existe", "?"):
            with self.subTest(pedido=pedido):
                dados = self.dados(ordenar=pedido)
                self.assertEqual(dados["ordenar"], "")
                self.assertEqual(dados["linhas"][0]["id"], self.l1.pk)

    def test_ordenacao_padrao(self):
        Exibicao.objects.filter(pk=self.exibicao.pk).update(ordenar_por="-quantidade")
        dados = self.dados()
        self.assertEqual((dados["ordenar"], dados["linhas"][0]["descricao"]), ("-quantidade", "Porcas"))

    def test_filtros_fixos_e_filtro_registrado(self):
        Exibicao.objects.filter(pk=self.exibicao.pk).update(filtros=[{"campo": "situacao", "valor": "A"}])
        self.assertEqual(self.dados()["total"], 2)

        registry.register_queryset_filter("lancamentos")(lambda qs, request: qs.filter(conferido=True))
        self.addCleanup(registry._filtros.pop, "lancamentos")
        self.assertEqual([l["descricao"] for l in self.dados()["linhas"]], ["Parafusos"])

    def test_id_da_pagina_chega_ao_filtro_registrado(self):
        """Página de detalhe (paginas_pci repassa o ?id= da página): `id` não é filtro de coluna."""
        recebidos = []

        def por_id(qs, request):
            recebidos.append(request.GET.get("id"))
            return qs.filter(pk=request.GET.get("id")) if request.GET.get("id") else qs.none()

        registry.register_queryset_filter("lancamentos")(por_id)
        self.addCleanup(registry._filtros.pop, "lancamentos")
        dados = self.dados(id=str(self.l1.pk))
        self.assertEqual([l["id"] for l in dados["linhas"]], [self.l1.pk])
        self.assertEqual(self.dados()["total"], 0)
        response = self.client.get(URL_CSV, {"id": str(self.l1.pk)})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(recebidos, [str(self.l1.pk), None, str(self.l1.pk)])

    def test_fonte_registrada(self):
        registry.register_exibicao_source("lancamentos")(lambda request, exibicao: Lancamento.objects.filter(quantidade__gt=1))
        self.addCleanup(registry._fontes.pop, "lancamentos")
        self.assertEqual(self.dados()["total"], 2)

    def test_filtros_do_usuario(self):
        for nome in ("descricao", "situacao", "valor", "vencimento", "criado_em", "conferido"):
            self.coluna(nome, filtravel=True)
        casos = [
            ({"f.descricao": "parafu"}, ["Parafusos"]),
            ({"f.situacao": "P"}, ["Porcas"]),
            ({"f.valor__gte": "10", "f.valor__lte": "50"}, ["Parafusos"]),
            ({"f.valor__gte": "4,25"}, ["Parafusos", "Porcas", "Arruelas"]),
            ({"f.vencimento__gte": "2026-03-15"}, ["Porcas"]),
            ({"f.criado_em__lte": "2026-03-10"}, ["Parafusos", "Porcas", "Arruelas"]),
            ({"f.criado_em__gte": "2026-03-11"}, []),
            ({"f.conferido": "true"}, ["Parafusos"]),
            ({"f.conferido": "false", "f.descricao": ""}, ["Porcas", "Arruelas"]),
        ]
        Exibicao.objects.filter(pk=self.exibicao.pk).update(paginacao=50)
        for params, esperado in casos:
            with self.subTest(params=params):
                self.assertEqual([l["descricao"] for l in self.dados(**params)["linhas"]], esperado)

    def test_filtro_invalido_e_recusado(self):
        self.coluna("valor", filtravel=True)
        self.coluna("situacao", filtravel=True)
        for params in ({"f.quantidade__gte": "1"}, {"f.responsavel__senha": "x"}, {"f.valor": "10"},
                       {"f.valor__gte": "dez"}, {"f.situacao": "Z"}, {"f.situacao__gte": "A"}):
            with self.subTest(params=params):
                response = self.client.get(URL, params)
                self.assertEqual(response.status_code, 400)
                self.assertTrue(response.json()["erro"])

    def test_totais_sobre_todos_os_filtrados(self):
        self.coluna("valor", totalizar="soma")
        self.coluna("quantidade", totalizar="media")
        self.coluna("descricao", totalizar="contagem")
        self.coluna("vencimento", totalizar="max")
        totais = self.dados()["totais"]
        self.assertEqual(totais, {"valor": "114.75", "quantidade": 14 / 3, "descricao": 3, "vencimento": "2026-04-01"})
        self.assertEqual(self.dados(busca="por")["totais"]["valor"], "4.25")

    def test_configuracao_quebrada_vira_500_sem_detalhes(self):
        Exibicao.objects.filter(pk=self.exibicao.pk).update(campos_auto=["responsavel__senha"])
        with self.assertLogs("exibicao_pci", "WARNING"):
            response = self.client.get(URL)
        self.assertEqual(response.status_code, 403)
        self.assertNotIn("senha", response.json()["erro"])


class OfflineTests(Base):
    """?tudo=1: a cópia que o aparelho baixa para usar sem internet."""

    def test_tudo_numa_pagina_so_ignorando_busca_filtros_e_paginacao(self):
        dados = self.dados(tudo=1, pagina=2, busca="por", **{"f.situacao": "A"})
        self.assertEqual([l["descricao"] for l in dados["linhas"]], ["Parafusos", "Porcas", "Arruelas"])
        self.assertEqual((dados["total"], dados["pagina"], dados["total_paginas"], dados["completo"]), (3, 1, 1, True))

    def test_limite_na_ordenacao_padrao(self):
        Exibicao.objects.filter(pk=self.exibicao.pk).update(offline_limite=2, ordenar_por="-valor")
        dados = self.dados(tudo=1)
        self.assertEqual([l["descricao"] for l in dados["linhas"]], ["Arruelas", "Parafusos"])
        self.assertEqual((dados["total"], dados["completo"], dados["ordenar"]), (3, False, "-valor"))

    @override_settings(EXIBICAO_PCI_MAX_OFFLINE=1)
    def test_limite_tem_teto(self):
        self.assertEqual(len(self.dados(tudo=1)["linhas"]), 1)
        Exibicao.objects.filter(pk=self.exibicao.pk).update(offline_limite=5)
        self.assertEqual(len(self.dados(tudo=1)["linhas"]), 1)

    def test_zero_nao_baixa(self):
        Exibicao.objects.filter(pk=self.exibicao.pk).update(offline_limite=0)
        self.assertEqual(self.client.get(URL, {"tudo": 1}).status_code, 400)
        self.assertEqual(self.client.get(URL).status_code, 200)

    def test_filtro_registrado_e_permissao_valem(self):
        registry._filtros["lancamentos"] = lambda qs, request: qs.filter(situacao="P")
        self.addCleanup(registry._filtros.pop, "lancamentos", None)
        self.assertEqual([l["descricao"] for l in self.dados(tudo=1)["linhas"]], ["Porcas"])
        self.client.logout()
        self.assertEqual(self.client.get(URL, {"tudo": 1}).status_code, 401)


class ExportacaoTests(Base):
    def csv(self, **params):
        response = self.client.get(URL_CSV, params)
        self.assertEqual(response.status_code, 200, response.content)
        return response

    def test_csv_com_filtros_e_formato_pt_br(self):
        response = self.csv(busca="par", ordenar="descricao")
        self.assertEqual(response["Content-Type"], "text/csv; charset=utf-8")
        self.assertIn('filename="lancamentos.csv"', response["Content-Disposition"])
        linhas = response.content.decode("utf-8").splitlines()
        self.assertTrue(linhas[0].startswith("﻿Descricao;Fornecedor;"))
        self.assertEqual(linhas[1], "Parafusos;Acme;11222333000181;Aberto;10,50;3;01/03/2026;10/03/2026 14:30;Sim")
        self.assertEqual(len(linhas), 2)

    def test_csv_so_colunas_pedidas(self):
        linhas = self.csv(colunas="valor,descricao,nao_existe").content.decode("utf-8").splitlines()
        self.assertEqual(linhas[0], "﻿Descricao;Valor")

    def test_csv_neutraliza_formulas(self):
        Lancamento.objects.filter(pk=self.l1.pk).update(descricao="=HYPERLINK(1)")
        self.assertIn("'=HYPERLINK(1)", self.csv().content.decode("utf-8"))

    def test_csv_numero_negativo_nao_vira_texto(self):
        self.assertEqual(consulta._celula_csv(-5), "-5")
        self.assertEqual(consulta._celula_csv(Decimal("-1.50")), "-1,50")
        self.assertEqual(consulta._celula_csv(-0.5), "-0,5")
        self.assertEqual(consulta._celula_csv("-5"), "'-5")

    def test_csv_exige_permissao_e_acesso(self):
        Exibicao.objects.filter(pk=self.exibicao.pk).update(permite_exportar=False)
        self.assertEqual(self.client.get(URL_CSV).status_code, 403)
        self.client.logout()
        self.assertEqual(self.client.get(URL_CSV).status_code, 401)

    @override_settings(EXIBICAO_PCI_MAX_EXPORTACAO=2)
    def test_csv_acima_do_limite(self):
        response = self.client.get(URL_CSV)
        self.assertEqual(response.status_code, 400)
        self.assertIn("limite", response.json()["erro"])


class PermissaoExibicaoTests(Base):
    def setUp(self):
        super().setUp()
        Exibicao.objects.filter(pk=self.exibicao.pk).update(permissao="auth.view_user")

    def test_sem_permissao_403(self):
        self.assertEqual(self.client.get("/api/exibicoes/lancamentos/dados/").status_code, 403)
        self.assertEqual(self.client.get("/api/exibicoes/lancamentos/exportar/").status_code, 403)

    def test_com_permissao_libera(self):
        from django.contrib.auth.models import Permission

        self.usuario.user_permissions.add(Permission.objects.get(content_type__app_label="auth", codename="view_user"))
        self.assertEqual(self.client.get("/api/exibicoes/lancamentos/dados/").status_code, 200)

    def test_exibicao_publica_nao_pode_ter_permissao(self):
        exibicao = Exibicao.objects.get(pk=self.exibicao.pk)
        exibicao.publica = True
        with self.assertRaises(ValidationError):
            exibicao.full_clean()

    def test_superusuario_passa_sem_permissao(self):
        get_user_model().objects.create_superuser("admin", "admin@exemplo.com", "x")
        self.client.login(username="admin", password="x")
        self.assertEqual(self.client.get("/api/exibicoes/lancamentos/dados/").status_code, 200)

    def test_anonimo_recebe_401(self):
        self.client.logout()
        self.assertEqual(self.client.get("/api/exibicoes/lancamentos/dados/").status_code, 401)


@contextlib.contextmanager
def pci_auth_falso(permitidos=(), catalogo=(), exigir=True):
    """Simula o pacote pci_auth (não instalado no venv do ComponentesPWA) e liga o modo pci_auth."""
    pacote = types.ModuleType("pci_auth")
    modulo_permissoes = types.ModuleType("pci_auth.permissoes")
    modulo_permissoes.pode = lambda usuario, codigo, no=None: usuario.is_superuser or codigo in permitidos
    modulo_conf = types.ModuleType("pci_auth.conf")
    modulo_conf.valor = lambda nome: {"PERMISSOES": dict.fromkeys(catalogo, ""), "EXIGIR_PERMISSOES": exigir}[nome]
    pacote.permissoes, pacote.conf = modulo_permissoes, modulo_conf
    falsos = {"pci_auth": pacote, "pci_auth.permissoes": modulo_permissoes, "pci_auth.conf": modulo_conf}
    with mock.patch.dict(sys.modules, falsos), mock.patch("exibicao_pci.permissoes._pci_auth_ativo", return_value=True):
        yield


class PciAuthExibicaoTests(Base):
    def setUp(self):
        super().setUp()
        Exibicao.objects.filter(pk=self.exibicao.pk).update(permissao="produto.ver")

    def test_validacao_catalogo_vazio(self):
        from exibicao_pci.permissoes import validar_codename

        with pci_auth_falso():
            validar_codename("produto.ver")
            for invalido in ("produto", "Produto.Ver"):
                with self.assertRaises(ValidationError, msg=invalido):
                    validar_codename(invalido)

    def test_validacao_catalogo_cheio(self):
        from exibicao_pci.permissoes import validar_codename

        with pci_auth_falso(catalogo=["produto.ver"]):
            validar_codename("produto.ver")
            with self.assertRaises(ValidationError):
                validar_codename("produto.criar")

    def test_dados_403_e_200_seguindo_o_pode(self):
        with pci_auth_falso():
            self.assertEqual(self.client.get(URL).status_code, 403)
            self.assertEqual(self.client.get(URL_CSV).status_code, 403)
        with pci_auth_falso(permitidos=["produto.ver"]):
            self.assertEqual(self.client.get(URL).status_code, 200)


URL_CALC = "/api/exibicoes/calc/dados/"
URL_CALC_CSV = "/api/exibicoes/calc/exportar/"


def calculada(nome="total", operacao="multiplicar", campos=("valor", "quantidade"), **extra):
    return {"nome": nome, "operacao": operacao, "campos": list(campos), **extra}


class ColunasCalculadasTests(Base):
    """valor × quantidade: Parafusos 31,50 · Porcas 42,50 · Arruelas 100,00."""

    def criar(self, *calculadas, campos_auto=("descricao", "valor", "quantidade"), **extra):
        exibicao = Exibicao(
            slug="calc", nome="Calc", auto_model="testes_pci.Lancamento", campos_auto=list(campos_auto),
            colunas_calculadas=list(calculadas), paginacao=10, permite_exportar=True, **extra,
        )
        exibicao.full_clean()
        exibicao.save()
        return exibicao

    def get(self, url=URL_CALC, **params):
        response = self.client.get(url, params)
        self.assertEqual(response.status_code, 200, response.content)
        return response

    def por_descricao(self, nome="total", **params):
        return {l["descricao"]: l[nome] for l in self.get(**params).json()["linhas"]}

    # ── validação ──

    def assertInvalida(self, definicao, trecho, **extra):
        with self.assertRaises(ValidationError) as ctx:
            self.criar(definicao, **extra)
        self.assertIn("colunas_calculadas", ctx.exception.message_dict)
        self.assertIn(trecho, ctx.exception.message_dict["colunas_calculadas"][0])

    def test_definicoes_invalidas(self):
        self.assertInvalida(calculada(nome="Total"), "minúsculo")
        self.assertInvalida(calculada(nome="a__b"), "sem '__'")
        self.assertInvalida(calculada(nome="valor"), "já é usado")  # coluna de campos_auto
        self.assertInvalida(calculada(nome="conferido"), "igual a um campo")  # campo fora de campos_auto
        self.assertInvalida(calculada(operacao="potencia"), "'operacao'")
        self.assertInvalida(calculada(campos=["valor"]), "exatamente dois")
        self.assertInvalida(calculada(campos=["valor", "quantidade", "valor"]), "exatamente dois")
        self.assertInvalida(calculada(campos=["valor", "descricao"]), "não é um campo numérico")
        self.assertInvalida(calculada(campos=["valor", "nao_existe"]), "não é um campo")
        self.assertInvalida(calculada(casas=7), "'casas'")
        self.assertInvalida(calculada(casas="2"), "'casas'")
        self.assertInvalida("x", "objeto JSON")
        with self.assertRaises(ValidationError) as ctx:
            self.criar(calculada(), calculada())
        self.assertIn("já é usado", ctx.exception.message_dict["colunas_calculadas"][0])

    def test_operando_atravessando_model_fora_da_whitelist(self):
        self.assertInvalida(calculada(campos=["valor", "responsavel__id"]), "whitelist")

    def test_lista_invalida(self):
        exibicao = Exibicao(slug="calc", nome="Calc", auto_model="testes_pci.Lancamento",
                            colunas_calculadas={"nome": "x"})
        with self.assertRaises(ValidationError) as ctx:
            exibicao.full_clean()
        self.assertIn("lista", ctx.exception.message_dict["colunas_calculadas"][0])

    # ── schema ──

    def test_schema_coluna_depois_das_base_com_padroes(self):
        self.criar(calculada(nome="valor_total", casas=3))
        colunas = exibicao_para_embutir("calc")["schema"]["colunas"]
        self.assertEqual([c["name"] for c in colunas], ["descricao", "valor", "quantidade", "valor_total"])
        self.assertEqual(colunas[-1], {
            "name": "valor_total", "label": "Valor total", "tipo": "decimal", "ordenavel": True,
            "buscavel": False, "filtravel": False, "filtro": None, "totalizar": "",
            "config": {"casas": 3}, "opcoes": None,
        })

    def test_schema_overrides(self):
        exibicao = self.criar(calculada(label="Total"))
        ExibicaoColuna.objects.create(exibicao=exibicao, nome="total", tipo="moeda", label="Total (R$)",
                                      ordem=1, totalizar="soma", config={"largura": "8rem"})
        coluna = exibicao_para_embutir("calc")["schema"]["colunas"][-1]
        self.assertEqual((coluna["tipo"], coluna["label"], coluna["totalizar"], coluna["config"]),
                         ("moeda", "Total (R$)", "soma", {"casas": 2, "largura": "8rem"}))
        ExibicaoColuna.objects.filter(exibicao=exibicao, nome="total").update(visivel=False)
        self.assertNotIn("total", [c["name"] for c in exibicao_para_embutir("calc")["schema"]["colunas"]])
        self.assertNotIn("total", self.get().json()["linhas"][0])

    def test_override_com_busca_ou_filtro_recusado(self):
        exibicao = self.criar(calculada())
        for atributo in ("filtravel", "buscavel"):
            with self.subTest(atributo):
                override = ExibicaoColuna(exibicao=exibicao, nome="total", **{atributo: True})
                with self.assertRaises(ValidationError) as ctx:
                    override.full_clean()
                self.assertIn("busca nem filtro", ctx.exception.message_dict[atributo][0])

    def test_filtro_na_calculada_pela_url_e_recusado(self):
        self.criar(calculada())
        self.assertEqual(self.client.get(URL_CALC, {"f.total__gte": "1"}).status_code, 400)

    # ── consulta ──

    def test_quatro_operacoes(self):
        self.criar(
            calculada(nome="soma", operacao="somar"),
            calculada(nome="sub", operacao="subtrair"),
            calculada(nome="mult", operacao="multiplicar"),
            calculada(nome="div", operacao="dividir", campos=["valor", "quantidade"], casas=4),
            calculada(nome="div_inteira", operacao="dividir", campos=["quantidade", "quantidade"], casas=0),
        )
        linha = {l["descricao"]: l for l in self.get().json()["linhas"]}["Parafusos"]
        self.assertEqual((linha["soma"], linha["sub"], linha["mult"], linha["div"], linha["div_inteira"]),
                         ("13.50", "7.50", "31.50", "3.5000", "1"))
        porcas = {l["descricao"]: l for l in self.get().json()["linhas"]}["Porcas"]
        self.assertEqual(porcas["div"], "0.4250")

    def test_divisao_entre_inteiros_nao_trunca(self):
        Lancamento.objects.filter(pk=self.l2.pk).update(quantidade=7)
        self.criar(calculada(nome="metade", operacao="dividir", campos=["quantidade", "fornecedor__frete"]))
        self.beta.frete = Decimal("2")
        self.beta.save()
        self.assertEqual(self.por_descricao("metade")["Porcas"], "3.50")

    def test_operando_por_fk_nulo_e_divisao_por_zero(self):
        self.acme.frete = Decimal("2.50")
        self.acme.save()
        self.beta.frete = Decimal("0")
        self.beta.save()
        self.criar(
            calculada(nome="com_frete", operacao="somar", campos=["valor", "fornecedor__frete"]),
            calculada(nome="por_frete", operacao="dividir", campos=["valor", "fornecedor__frete"]),
        )
        self.assertEqual(self.por_descricao("com_frete"), {"Parafusos": "13.00", "Porcas": "4.25", "Arruelas": None})
        self.assertEqual(self.por_descricao("por_frete"), {"Parafusos": "4.20", "Porcas": None, "Arruelas": None})

    def test_ordenacao_nos_dois_sentidos(self):
        Lancamento.objects.filter(pk=self.l3.pk).update(valor=Decimal("20"))  # Arruelas 20,00
        self.criar(calculada())
        self.assertEqual(list(self.por_descricao(ordenar="total")), ["Arruelas", "Parafusos", "Porcas"])
        self.assertEqual(list(self.por_descricao(ordenar="-total")), ["Porcas", "Parafusos", "Arruelas"])
        self.assertEqual(self.get(ordenar="-total").json()["ordenar"], "-total")

    def test_ordenacao_padrao_pela_calculada(self):
        self.criar(calculada(), ordenar_por="-total")
        self.assertEqual(list(self.por_descricao()), ["Arruelas", "Porcas", "Parafusos"])

    def test_total_sobre_todos_os_filtrados_e_paginacao(self):
        exibicao = self.criar(calculada())
        Exibicao.objects.filter(pk=exibicao.pk).update(paginacao=1)
        ExibicaoColuna.objects.create(exibicao=exibicao, nome="total", totalizar="soma")
        ExibicaoColuna.objects.create(exibicao=exibicao, nome="valor", filtravel=True)
        dados = self.get().json()
        self.assertEqual((len(dados["linhas"]), dados["total"], dados["totais"]["total"]), (1, 3, "174.00"))
        self.assertEqual(self.get(busca="por").json()["totais"]["total"], "42.50")
        self.assertEqual(self.get(**{"f.valor__lte": "50"}).json()["totais"]["total"], "74.00")
        self.assertEqual(self.get(pagina=2).json()["linhas"][0]["total"], "42.50")

    def test_csv(self):
        self.criar(calculada(label="Total"))
        linhas = self.get(URL_CALC_CSV, ordenar="total").content.decode("utf-8").splitlines()
        self.assertEqual(linhas[0], "﻿Descricao;Valor;Quantidade;Total")
        self.assertEqual(linhas[1], "Parafusos;10,50;3;31,50")
        so_total = self.get(URL_CALC_CSV, colunas="total,descricao", ordenar="-total").content.decode("utf-8")
        self.assertEqual(so_total.splitlines()[1], "Arruelas;100,00")

    def test_fonte_registrada_recebe_o_annotate(self):
        self.criar(calculada())
        with mock.patch.object(registry, "_fontes", {"calc": lambda request, exibicao: Lancamento.objects.filter(situacao="A")}):
            self.assertEqual(self.por_descricao(), {"Parafusos": "31.50", "Arruelas": "100.00"})
