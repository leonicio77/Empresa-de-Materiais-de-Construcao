"""
Testes do paginas_pci. Rode na app hospedeira com:
    python manage.py test paginas_pci
"""

import importlib
import json
import re
import contextlib
import sys
import types
from unittest import mock

from django.contrib.auth import get_user_model
from django.apps import apps as apps_globais
from django.contrib.auth.models import AnonymousUser, Permission
from django.core.exceptions import ValidationError
from django.test import TestCase, override_settings
from django.urls import reverse

from exibicao_pci.models import Exibicao
from formulario_pci.models import Formulario
from paginas_pci import registry
from paginas_pci.models import Aplicacao, BlocoAcao, BlocoConteudo, Menu, MenuItem, Pagina, PaginaSecao, validar_url_do_item
from paginas_pci.permissoes import permissoes_do_usuario, pode_ver_pagina, validar_codename


def _dados_do_shell(response):
    corpo = response.content.decode()
    m = re.search(r'<script id="paginas-pci-dados" type="application/json">(.*?)</script>', corpo, re.S)
    return json.loads(m.group(1))


@override_settings(PAGINAS_PCI_MODELS_PERMITIDOS=["auth.User"], FORMULARIO_PCI_MODELS_PERMITIDOS=["auth.User"])
class PaginasPciTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x")
        app = Aplicacao.objects.create(slug="painel", nome="Painel", descricao_barra_titulo="PCI", cor_primaria="#0f766e")
        cls.inicio = Pagina.objects.create(aplicacao=app, slug="inicio", titulo="Início", ordem=0)
        cls.publica = Pagina.objects.create(aplicacao=app, slug="sobre", titulo="Sobre", publica=True, ordem=1)
        secao = PaginaSecao.objects.create(pagina=cls.inicio, ordem=1, layout_colunas="2-1")
        cls.kpi = BlocoConteudo.objects.create(
            secao=secao, ordem=1, tipo="kpi",
            configuracao={"auto_model": "auth.User", "filtros": [{"campo": "is_staff", "valor": False}], "cor": "blue"},
        )
        Formulario.objects.create(
            slug="cadastro-usuario", nome="Cadastro de usuário", auto_model="auth.User",
            campos_auto=["username", "email"],
        )
        cls.form = BlocoConteudo.objects.create(
            secao=secao, ordem=2, tipo="formulario",
            # acao_submit/campos_form: formato antigo, agora ignorado.
            configuracao={
                "formulario_slug": "cadastro-usuario", "botao_texto": "Salvar",
                "acao_submit": "ds_teste_salvar", "campos_form": [{"nome": "nome"}],
            },
        )
        BlocoAcao.objects.create(bloco=cls.kpi, rotulo="Sobre", tipo_acao="link_pagina", url_destino="sobre", variante="secundario")
        BlocoAcao.objects.create(bloco=cls.kpi, rotulo="Salvar", tipo_acao="datasource", url_destino="ds_teste_salvar", ordem=1)
        BlocoConteudo.objects.create(secao=secao, ordem=3, tipo="texto", visivel=False, configuracao={"conteudo": "oculto"})
        menu = Menu.objects.create(aplicacao=app, titulo="Principal")
        MenuItem.objects.create(menu=menu, titulo="Início", pagina=cls.inicio)

        registry.register_datasource("ds_teste_salvar")(lambda request, config: {"ok": config["dados"]})
        registry.register_datasource("ds_teste_outro")(lambda request, config: {"vazou": True})

    def setUp(self):
        self.client.force_login(self.usuario)

    def test_shell_exige_login_em_pagina_privada(self):
        self.client.logout()
        response = self.client.get("/painel/inicio/")
        self.assertEqual(response.status_code, 302)

    def test_shell_embute_json_da_pagina(self):
        response = self.client.get("/painel/inicio/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["X-Paginas-PCI"], "1")
        dados = _dados_do_shell(response)

        self.assertEqual(dados["aplicacao"]["cor_primaria"], "#0f766e")
        self.assertEqual(dados["aplicacao"]["url_inicio"], "/painel/inicio/")
        self.assertTrue(dados["menus"]["principal"]["itens"][0]["ativo"])
        self.assertEqual(dados["menus"]["registrar"], {"titulo": "", "itens": []})
        self.assertEqual(dados["pagina"]["modo"], "normal")
        self.assertFalse(dados["pagina"]["publica"])
        self.assertEqual(dados["urls"]["eu"], "/api/paginas/eu/")
        secao = dados["secoes"][0]
        self.assertEqual(secao["colunas"], [2, 1])
        self.assertEqual([b["tipo"] for b in secao["blocos"]], ["kpi", "formulario"])  # invisível fica de fora

    def test_cookie_do_dono_do_cache_acompanha_login_e_logout(self):
        dono = self.client.get("/painel/sobre/").cookies["pci_dono"]
        self.assertRegex(dono.value, r"^[0-9a-f]{16}$")  # opaco: não é o pk
        self.assertFalse(dono["httponly"])  # o frontend precisa ler
        self.assertNotIn("usuario", _dados_do_shell(self.client.get("/painel/sobre/")))  # nada no HTML cacheável

        # Login de outro usuário fora das páginas (middleware): cookie novo.
        outro = get_user_model().objects.create_user("bia", "bia@exemplo.com", "x")
        self.client.force_login(outro)
        novo = self.client.get("/api/paginas/csrf/").cookies["pci_dono"].value
        self.assertNotIn(novo, ("", dono.value))

        # Logout (qualquer resposta depois dele): cookie apagado.
        self.client.logout()
        self.client.cookies["pci_dono"] = novo  # o test client zera os cookies no logout; o navegador, não
        apagado = self.client.get("/api/paginas/csrf/").cookies["pci_dono"]
        self.assertEqual((apagado.value, apagado["max-age"]), ("", 0))

    def test_sem_o_middleware_avisa_no_check(self):
        from paginas_pci.dono import checar_middleware

        self.assertEqual(checar_middleware(None), [])
        with self.settings(MIDDLEWARE=[]):
            self.assertEqual([a.id for a in checar_middleware(None)], ["paginas_pci.W001"])

    def test_configuracao_so_expoe_chaves_de_apresentacao(self):
        kpi = _dados_do_shell(self.client.get("/painel/inicio/"))["secoes"][0]["blocos"][0]
        self.assertNotIn("auto_model", kpi["config"])
        self.assertNotIn("filtros", kpi["config"])
        self.assertEqual(kpi["config"]["cor"], "azul")  # nome Tailwind legado normalizado
        self.assertTrue(kpi["dinamico"])

    def test_link_pagina_resolve_slug(self):
        acao = _dados_do_shell(self.client.get("/painel/inicio/"))["secoes"][0]["blocos"][0]["acoes"][0]
        self.assertEqual(acao["url"], "/painel/sobre/")
        self.assertEqual(acao["variante"], "secundario")

    def test_dados_do_bloco(self):
        response = self.client.get(f"/api/paginas/dados/{self.kpi.pk}/")
        self.assertEqual(response.json(), {"valor": 1})

    def test_bloco_registro_exige_datasource_e_nao_expoe_config(self):
        secao = self.inicio.secoes.first()
        com_ds = BlocoConteudo.objects.create(
            secao=secao, ordem=10, tipo="registro", datasource="ds_teste_detalhe",
            configuracao={"auto_model": "auth.User", "chave_interna": 1},
        )
        sem_ds = BlocoConteudo.objects.create(
            secao=secao, ordem=11, tipo="registro",
            configuracao={"auto_model": "auth.User"},
        )
        registry.register_datasource("ds_teste_detalhe")(
            lambda request, config: {"titulo": "Item 1", "campos": [{"rotulo": "Nome", "valor": "Ana"}]}
        )
        self.addCleanup(registry._datasources.pop, "ds_teste_detalhe", None)

        blocos = {b["id"]: b for b in _dados_do_shell(self.client.get("/painel/inicio/"))["secoes"][0]["blocos"]}
        self.assertEqual(blocos[com_ds.pk]["tipo"], "registro")
        self.assertTrue(blocos[com_ds.pk]["dinamico"])
        self.assertEqual(blocos[com_ds.pk]["config"], {})
        self.assertFalse(blocos[sem_ds.pk]["dinamico"])
        self.assertEqual(blocos[sem_ds.pk]["config"], {})

        resposta = self.client.get(f"/api/paginas/dados/{com_ds.pk}/")
        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(
            resposta.json(),
            {"titulo": "Item 1", "campos": [{"rotulo": "Nome", "valor": "Ana"}]},
        )

    def test_bloco_formulario_embute_o_formulario_pci(self):
        form = _dados_do_shell(self.client.get("/painel/inicio/"))["secoes"][0]["blocos"][1]
        self.assertEqual(set(form["config"]), {"botao_texto", "formulario"})
        self.assertEqual(form["config"]["botao_texto"], "Salvar")
        formulario = form["config"]["formulario"]
        self.assertEqual(formulario["slug"], "cadastro-usuario")
        self.assertEqual(formulario["submit_url"], "/api/formularios/cadastro-usuario/submit/")
        self.assertEqual([c["name"] for c in formulario["schema"]["fields"]], ["username", "email"])

    def test_bloco_formulario_resolve_apos_salvar(self):
        def apos(valor):
            BlocoConteudo.objects.filter(pk=self.form.pk).update(
                configuracao={"formulario_slug": "cadastro-usuario", "apos_salvar": valor},
            )
            return _dados_do_shell(self.client.get("/painel/inicio/"))["secoes"][0]["blocos"][1]["config"]

        self.assertEqual(
            apos({"pagina": "sobre", "campo_id": " movimentacao_id "})["apos_salvar"],
            {"url": "/painel/sobre/", "campo_id": "movimentacao_id"},
        )
        self.assertEqual(apos({"pagina": "sobre"})["apos_salvar"], {"url": "/painel/sobre/"})
        for invalido in ({"pagina": "nao existe"}, {"pagina": 3}, "sobre", None):
            with self.subTest(invalido=invalido):
                self.assertNotIn("apos_salvar", apos(invalido))

    def test_bloco_formulario_resolve_id_preenche(self):
        def config(valor):
            BlocoConteudo.objects.filter(pk=self.form.pk).update(
                configuracao={"formulario_slug": "cadastro-usuario", "id_preenche": valor},
            )
            return _dados_do_shell(self.client.get("/painel/inicio/"))["secoes"][0]["blocos"][1]["config"]

        self.assertEqual(config(" email ")["id_preenche"], "email")
        with self.assertLogs("paginas_pci.serializacao", level="WARNING"):
            for invalido in ("nao_existe", "", 3, ["email"]):
                with self.subTest(invalido=invalido):
                    self.assertNotIn("id_preenche", config(invalido))
        self.assertNotIn("id_preenche", config(None))

    def test_bloco_formulario_indisponivel_vira_erro(self):
        for configuracao in ({}, {"formulario_slug": "nao-existe"}):
            BlocoConteudo.objects.filter(pk=self.form.pk).update(configuracao=configuracao)
            form = _dados_do_shell(self.client.get("/painel/inicio/"))["secoes"][0]["blocos"][1]
            self.assertNotIn("formulario", form["config"])
            self.assertTrue(form["config"]["erro"])

    def test_bloco_formulario_valida_configuracao(self):
        self.form.configuracao = {}
        with self.assertRaises(ValidationError):
            self.form.full_clean()

    def test_bloco_extensao_valida_nome_e_opcoes(self):
        secao = self.inicio.secoes.first()
        for config in ({}, {"nome": ""}, {"nome": "Gp_Qr"}, {"nome": "gp qr"}, {"nome": "-gp"}, {"nome": 3},
                       {"nome": "gp-qr", "opcoes": []}):
            with self.subTest(config=config), self.assertRaises(ValidationError):
                BlocoConteudo(secao=secao, ordem=20, tipo="extensao", configuracao=config).full_clean()
        BlocoConteudo(secao=secao, ordem=20, tipo="extensao",
                      configuracao={"nome": "gp-receber-qr", "opcoes": {"x": 1}}).full_clean()

    def test_bloco_extensao_expoe_so_nome_e_opcoes(self):
        secao = self.inicio.secoes.first()
        bloco = BlocoConteudo.objects.create(
            secao=secao, ordem=20, tipo="extensao",
            configuracao={"nome": "gp-qr", "opcoes": {"a": 1}, "interno": "segredo"},
        )
        blocos = {b["id"]: b for b in _dados_do_shell(self.client.get("/painel/inicio/"))["secoes"][0]["blocos"]}
        self.assertEqual(blocos[bloco.pk]["config"], {"nome": "gp-qr", "opcoes": {"a": 1}})
        self.assertFalse(blocos[bloco.pk]["dinamico"])

    def test_formulario_privado_em_pagina_publica_e_invalido(self):
        secao = PaginaSecao.objects.create(pagina=self.publica, ordem=1)
        bloco = BlocoConteudo(secao=secao, ordem=1, tipo="formulario", configuracao={"formulario_slug": "cadastro-usuario"})
        with self.assertRaises(ValidationError):
            bloco.full_clean()
        Formulario.objects.filter(slug="cadastro-usuario").update(publica=True)
        bloco.full_clean()

    def test_pagina_publica_nao_embute_formulario_privado(self):
        secao = PaginaSecao.objects.create(pagina=self.publica, ordem=1)
        BlocoConteudo.objects.create(secao=secao, ordem=1, tipo="formulario", configuracao={"formulario_slug": "cadastro-usuario"})
        form = _dados_do_shell(self.client.get("/painel/sobre/"))["secoes"][0]["blocos"][0]
        self.assertNotIn("formulario", form["config"])
        self.assertIn("não é público", form["config"]["erro"])

    def test_formulario_nao_dispara_mais_acao_submit(self):
        response = self.client.post(
            f"/api/paginas/acao/{self.form.pk}/",
            {"acao": "ds_teste_salvar", "dados": {"nome": "Ana"}},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

    def test_acao_do_proprio_bloco(self):
        response = self.client.post(
            f"/api/paginas/acao/{self.kpi.pk}/",
            {"acao": "ds_teste_salvar", "dados": {"nome": "Ana"}},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["resultado"], {"ok": {"nome": "Ana"}})

    def test_acao_de_outro_datasource_e_bloqueada(self):
        response = self.client.post(
            f"/api/paginas/acao/{self.kpi.pk}/",
            {"acao": "ds_teste_outro", "dados": {}},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

    def test_api_pagina_detalhe_respeita_publica(self):
        self.client.logout()
        self.assertEqual(self.client.get("/api/paginas/painel/paginas/inicio/").status_code, 401)
        self.assertEqual(self.client.get("/api/paginas/painel/paginas/sobre/").status_code, 200)

    def test_service_worker_usa_urls_resolvidas(self):
        response = self.client.get("/paginas-pci-sw.js")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/javascript")
        corpo = response.content.decode()
        self.assertIn(
            "const PREFIXOS_SO_REDE = ['/api/paginas/dados/', '/api/paginas/acao/', '/api/paginas/csrf/', '/api/paginas/eu/', '/api/paginas/preparar/', '/api/exibicoes/', '/api/anoty/'];",
            corpo,
        )
        self.assertIn("self.PaginasPCI = ", corpo)

    def test_sw_dados_do_usuario_so_rede(self):
        corpo = self.client.get("/paginas-pci-sw.js").content.decode()
        m = re.search(r"const PREFIXOS_SO_REDE = \[(.*?)\];", corpo)
        self.assertIn(f"'{reverse('paginas-eu')}'", m.group(1))

    def test_service_worker_embute_caminhos_das_paginas_ativas(self):
        corpo = self.client.get("/paginas-pci-sw.js").content.decode()
        self.assertIn('new Set(["/painel/inicio/", "/painel/sobre/"])', corpo)

    def test_indice_do_service_worker(self):
        self.client.logout()
        dados = self.client.get("/api/paginas/sw-manifest/").json()
        self.assertEqual(dados["paginas"], ["/painel/inicio/", "/painel/sobre/"])
        self.assertIn("assets", dados)

    def test_bundle_pelo_nome_do_vite_com_storage_de_manifest(self):
        """Com ManifestStaticFilesStorage (produção), a entrada sai pelo nome do Vite:
        os chunks importam "./main-X.js", e o nome com hash do Django carregaria o
        bundle duas vezes (dois Reacts, tela em branco)."""
        manifest = {
            "src/main.tsx": {"file": "assets/main-X.js", "css": ["assets/main-Y.css"], "isEntry": True},
            "src/Lazy.tsx": {"file": "assets/Lazy-Z.js", "imports": ["src/main.tsx"]},
        }

        def static_com_hash(caminho):
            base, ponto, ext = caminho.rpartition(".")
            return f"/static/{base}.abc123.{ext}"

        with mock.patch("paginas_pci.bundle._manifest", return_value=manifest), \
                mock.patch("paginas_pci.views.static", side_effect=static_com_hash):
            corpo = self.client.get("/painel/inicio/").content.decode()
            assets = self.client.get("/api/paginas/sw-manifest/").json()["assets"]
        self.assertIn('<script type="module" src="/static/paginas_pci/dist/assets/main-X.js">', corpo)
        self.assertNotIn("main-X.abc123.js", corpo)
        self.assertIn("/static/paginas_pci/dist/assets/main-X.js", assets)
        self.assertIn("/static/paginas_pci/dist/assets/Lazy-Z.js", assets)

    @override_settings(PAGINAS_PCI_SERVICE_WORKER=True)
    def test_sw_autonomo_so_quando_configurado(self):
        corpo = self.client.get("/painel/inicio/").content.decode()
        self.assertIn("paginas-pci-sw.js?autonomo=1", corpo)

    @override_settings(PAGINAS_PCI_SERVICE_WORKER=False)
    def test_sw_autonomo_nao_registrado_quando_desligado(self):
        corpo = self.client.get("/painel/inicio/").content.decode()
        self.assertNotIn("serviceWorker.register", corpo)

    def test_csrf_devolve_token_novo_sem_cache(self):
        resposta = self.client.get(reverse("paginas-csrf"))
        self.assertEqual(resposta.status_code, 200)
        self.assertTrue(resposta.json()["csrf"])
        self.assertEqual(resposta["Cache-Control"], "no-store")
        self.assertIn("csrftoken", resposta.cookies)

    def test_urls_do_frontend_incluem_o_csrf(self):
        from paginas_pci.views import _urls_frontend
        self.assertEqual(_urls_frontend()["csrf"], "/api/paginas/csrf/")

    def test_sw_embute_a_fila_e_esvazia_no_background_sync(self):
        with mock.patch("paginas_pci.bundle.codigo_fila_sw", return_value="var PaginasPCIFila = {esvaziar(){}};"):
            corpo = self.client.get(reverse("paginas-sw")).content.decode()
        self.assertIn("var PaginasPCIFila = {esvaziar(){}};", corpo)
        self.assertIn("addEventListener('sync'", corpo)
        # Token CSRF sempre da rede, nunca do cache do componente
        self.assertIn("'/api/paginas/csrf/'", corpo)

    def test_sw_sem_build_da_fila_nao_registra_sync(self):
        with mock.patch("paginas_pci.bundle.codigo_fila_sw", return_value=""):
            corpo = self.client.get(reverse("paginas-sw")).content.decode()
        self.assertNotIn("addEventListener('sync'", corpo)
        self.assertIn("fila offline sem build", corpo)


@override_settings(PAGINAS_PCI_MODELS_PERMITIDOS=["auth.User"])
class BlocoAnotyTests(TestCase):
    """Bloco "anoty": delega ao anoty_pci (registro rápido por texto)."""

    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x")
        app = Aplicacao.objects.create(slug="campo", nome="Campo", descricao_barra_titulo="PCI")
        cls.pagina = Pagina.objects.create(aplicacao=app, slug="anotar", titulo="Anotar", ordem=0)
        cls.publica = Pagina.objects.create(aplicacao=app, slug="aberta", titulo="Aberta", publica=True, ordem=1)
        secao = PaginaSecao.objects.create(pagina=cls.pagina, ordem=1)
        cls.bloco = BlocoConteudo.objects.create(
            secao=secao, ordem=1, tipo="anoty", configuracao={"aplicacao": "pecuaria"},
        )

    def setUp(self):
        self.client.force_login(self.usuario)

    def _bloco(self, url="/campo/anotar/"):
        return _dados_do_shell(self.client.get(url))["secoes"][0]["blocos"][0]

    def test_embute_as_urls_e_a_aplicacao(self):
        bloco = self._bloco()
        self.assertEqual(bloco["tipo"], "anoty")
        self.assertEqual(set(bloco["config"]), {"anoty"})
        self.assertEqual(bloco["config"]["anoty"]["aplicacao"], "pecuaria")
        self.assertEqual(bloco["config"]["anoty"]["urls"]["enviar"], "/api/anoty/enviar/")

    def test_sem_aplicacao_mostra_todos_os_fluxos(self):
        BlocoConteudo.objects.filter(pk=self.bloco.pk).update(configuracao={})
        self.assertIsNone(self._bloco()["config"]["anoty"]["aplicacao"])

    def test_pagina_publica_vira_erro(self):
        secao = PaginaSecao.objects.create(pagina=self.publica, ordem=1)
        bloco = BlocoConteudo(secao=secao, ordem=1, tipo="anoty", configuracao={})
        with self.assertRaises(ValidationError):
            bloco.full_clean()
        bloco.save()
        config = self._bloco("/campo/aberta/")["config"]
        self.assertNotIn("anoty", config)
        self.assertIn("login", config["erro"])

    def test_sem_o_componente_vira_erro(self):
        with mock.patch("paginas_pci.anoty.apps.is_installed", return_value=False):
            self.assertIn("anoty_pci", self._bloco()["config"]["erro"])


class BlocoExibicaoTests(TestCase):
    """Bloco "exibicao": delega ao exibicao_pci, como o bloco "formulario" ao formulario_pci."""

    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x")
        app = Aplicacao.objects.create(slug="estoque", nome="Estoque", descricao_barra_titulo="PCI")
        cls.lista = Pagina.objects.create(aplicacao=app, slug="lista", titulo="Lista", ordem=0)
        cls.cadastro = Pagina.objects.create(aplicacao=app, slug="cadastro", titulo="Cadastro", ordem=1)
        cls.publica = Pagina.objects.create(aplicacao=app, slug="vitrine", titulo="Vitrine", publica=True, ordem=2)
        Exibicao.objects.create(slug="produtos", nome="Produtos", auto_model="testes_pci.Produto")
        secao = PaginaSecao.objects.create(pagina=cls.lista, ordem=1)
        cls.bloco = BlocoConteudo.objects.create(
            secao=secao, ordem=1, tipo="exibicao",
            configuracao={"exibicao_slug": "produtos", "editar": {"pagina": "cadastro"}},
        )

    def setUp(self):
        self.client.force_login(self.usuario)

    def _bloco(self, url="/estoque/lista/"):
        return _dados_do_shell(self.client.get(url))["secoes"][0]["blocos"][0]

    def test_embute_a_exibicao_e_o_link_de_edicao(self):
        bloco = self._bloco()
        self.assertEqual(bloco["tipo"], "exibicao")
        self.assertFalse(bloco["dinamico"])
        self.assertEqual(set(bloco["config"]), {"exibicao", "editar"})
        self.assertEqual(bloco["config"]["editar"], {"url": "/estoque/cadastro/", "campo_id": "id"})
        exibicao = bloco["config"]["exibicao"]
        self.assertEqual(exibicao["dados_url"], "/api/exibicoes/produtos/dados/")
        self.assertEqual([c["name"] for c in exibicao["schema"]["colunas"]], ["nome"])
        self.assertNotIn("auto_model", json.dumps(bloco))
        self.assertNotIn("exibicao_slug", bloco["config"])

    def test_editar_com_slug_invalido_fica_sem_link(self):
        BlocoConteudo.objects.filter(pk=self.bloco.pk).update(
            configuracao={"exibicao_slug": "produtos", "editar": {"pagina": "nao existe"}},
        )
        self.assertNotIn("editar", self._bloco()["config"])

    def test_editar_repassa_rotulo_e_icone_validos(self):
        BlocoConteudo.objects.filter(pk=self.bloco.pk).update(
            configuracao={
                "exibicao_slug": "produtos",
                "editar": {"pagina": "cadastro", "rotulo": "  Ver  ", "icone": " bi-eye "},
            },
        )
        self.assertEqual(
            self._bloco()["config"]["editar"],
            {"url": "/estoque/cadastro/", "campo_id": "id", "rotulo": "Ver", "icone": "bi-eye"},
        )
        for invalido in ({"rotulo": "   ", "icone": ""}, {"rotulo": 123, "icone": None}):
            BlocoConteudo.objects.filter(pk=self.bloco.pk).update(
                configuracao={"exibicao_slug": "produtos", "editar": {"pagina": "cadastro", **invalido}},
            )
            self.assertEqual(
                self._bloco()["config"]["editar"],
                {"url": "/estoque/cadastro/", "campo_id": "id"},
            )

    def test_link_leva_os_formularios_de_edicao_da_pagina_para_pre_carga(self):
        Formulario.objects.create(
            slug="produto-editar", nome="Editar produto", auto_model="testes_pci.Produto",
            campos_auto=["nome"], permite_edicao=True,
        )
        Formulario.objects.create(
            slug="produto-novo", nome="Novo produto", auto_model="testes_pci.Produto", campos_auto=["nome"],
        )
        secao = PaginaSecao.objects.create(pagina=self.cadastro, ordem=1)
        for ordem, slug in enumerate(["produto-editar", "produto-novo"]):
            BlocoConteudo.objects.create(secao=secao, ordem=ordem, tipo="formulario", configuracao={"formulario_slug": slug})
        self.assertEqual(
            self._bloco()["config"]["editar"]["pre_carregar"],
            [{"slug": "produto-editar", "registro_url": "/api/formularios/produto-editar/registro/__id__/"}],
        )
        Pagina.objects.filter(pk=self.cadastro.pk).update(disponivel_offline=False)
        self.assertNotIn("pre_carregar", self._bloco()["config"]["editar"])

    def test_preparar_lista_as_opcoes_dos_formularios_das_paginas_offline_permitidas(self):
        Formulario.objects.create(
            slug="usuario-grupos", nome="Grupos", auto_model="auth.User", campos_auto=["username", "groups"],
        )
        secao = PaginaSecao.objects.create(pagina=self.cadastro, ordem=1)
        BlocoConteudo.objects.create(secao=secao, ordem=1, tipo="formulario", configuracao={"formulario_slug": "usuario-grupos"})
        with self.settings(FORMULARIO_PCI_MODELS_PERMITIDOS=["auth.User"]):
            resposta = self.client.get("/api/paginas/preparar/")
            self.assertEqual(resposta["Cache-Control"], "no-store")
            self.assertEqual(resposta.json()["opcoes"], ["/api/formularios/usuario-grupos/opcoes/groups/"])
            Pagina.objects.filter(pk=self.cadastro.pk).update(permissao="auth.view_user")
            self.assertEqual(self.client.get("/api/paginas/preparar/").json()["opcoes"], [])
            Pagina.objects.filter(pk=self.cadastro.pk).update(permissao="", disponivel_offline=False)
            self.assertEqual(self.client.get("/api/paginas/preparar/").json()["opcoes"], [])
        self.client.logout()
        self.assertIn(self.client.get("/api/paginas/preparar/").status_code, (401, 403))

    def test_preparar_lista_as_exibicoes_das_paginas_offline_permitidas(self):
        preparar = lambda: self.client.get("/api/paginas/preparar/").json()["exibicoes"]  # noqa: E731
        self.assertEqual(preparar(), [{"dados_url": "/api/exibicoes/produtos/dados/"}])
        # Outro bloco com a mesma exibição: baixa uma vez só.
        BlocoConteudo.objects.create(secao=self.bloco.secao, ordem=2, tipo="exibicao", configuracao={"exibicao_slug": "produtos"})
        self.assertEqual(len(preparar()), 1)
        Exibicao.objects.filter(slug="produtos").update(offline_limite=0)
        self.assertEqual(preparar(), [])
        Exibicao.objects.filter(slug="produtos").update(offline_limite=None, permissao="auth.view_user")
        self.assertEqual(preparar(), [])
        Exibicao.objects.filter(slug="produtos").update(permissao="")
        Pagina.objects.filter(pk=self.lista.pk).update(disponivel_offline=False)
        self.assertEqual(preparar(), [])

    def test_preparar_leva_a_pre_carga_da_edicao(self):
        Formulario.objects.create(
            slug="produto-editar", nome="Editar produto", auto_model="testes_pci.Produto",
            campos_auto=["nome"], permite_edicao=True,
        )
        secao = PaginaSecao.objects.create(pagina=self.cadastro, ordem=1)
        BlocoConteudo.objects.create(secao=secao, ordem=1, tipo="formulario", configuracao={"formulario_slug": "produto-editar"})
        self.assertEqual(self.client.get("/api/paginas/preparar/").json()["exibicoes"], [{
            "dados_url": "/api/exibicoes/produtos/dados/",
            "pre_carregar": [{"slug": "produto-editar", "registro_url": "/api/formularios/produto-editar/registro/__id__/"}],
            "campo_id": "id",
        }])

    def test_preparar_leva_os_dados_da_pagina_de_detalhe(self):
        Exibicao.objects.create(slug="lotes", nome="Lotes", auto_model="testes_pci.Produto")
        secao = PaginaSecao.objects.create(pagina=self.cadastro, ordem=1)
        registro = BlocoConteudo.objects.create(secao=secao, ordem=1, tipo="registro", datasource="qualquer")
        BlocoConteudo.objects.create(secao=secao, ordem=2, tipo="exibicao", configuracao={"exibicao_slug": "lotes"})
        BlocoConteudo.objects.create(secao=secao, ordem=3, tipo="texto")
        preparar = lambda: self.client.get("/api/paginas/preparar/").json()["exibicoes"]  # noqa: E731
        self.assertEqual(preparar()[0], {
            "dados_url": "/api/exibicoes/produtos/dados/",
            "detalhe": {"blocos": [{"id": registro.pk, "params": {}}], "exibicoes": ["/api/exibicoes/lotes/dados/"]},
            "campo_id": "id",
        })
        Pagina.objects.filter(pk=self.cadastro.pk).update(permissao="auth.view_user")
        self.assertEqual(preparar()[0], {"dados_url": "/api/exibicoes/produtos/dados/"})

    def test_preparar_lista_os_blocos_de_dados_com_os_parametros_iniciais(self):
        secao = PaginaSecao.objects.create(pagina=self.cadastro, ordem=1)
        tabela = BlocoConteudo.objects.create(secao=secao, ordem=1, tipo="tabela", datasource="qualquer")
        kpi = BlocoConteudo.objects.create(secao=secao, ordem=2, tipo="kpi", configuracao={"auto_model": "testes_pci.Produto"})
        BlocoConteudo.objects.create(secao=secao, ordem=3, tipo="kpi")  # sem fonte: não é dinâmico
        BlocoConteudo.objects.create(secao=secao, ordem=4, tipo="registro", datasource="qualquer")  # depende do ?id=
        BlocoConteudo.objects.create(secao=secao, ordem=5, tipo="tabela", datasource="qualquer", visivel=False)
        self.assertEqual(self.client.get("/api/paginas/preparar/").json()["blocos"], [
            {"id": tabela.pk, "params": {"pagina": "1"}},
            {"id": kpi.pk, "params": {}},
        ])

    def test_secao_em_abas(self):
        PaginaSecao.objects.filter(pk=self.bloco.secao.pk).update(layout_colunas="abas")
        secao = _dados_do_shell(self.client.get("/estoque/lista/"))["secoes"][0]
        self.assertEqual((secao["abas"], secao["colunas"]), (True, [1]))
        PaginaSecao.objects.filter(pk=self.bloco.secao.pk).update(layout_colunas="2-1")
        secao = _dados_do_shell(self.client.get("/estoque/lista/"))["secoes"][0]
        self.assertEqual((secao["abas"], secao["colunas"]), (False, [2, 1]))

    def test_indisponivel_vira_erro(self):
        for configuracao in ({}, {"exibicao_slug": "nao-existe"}):
            BlocoConteudo.objects.filter(pk=self.bloco.pk).update(configuracao=configuracao)
            config = self._bloco()["config"]
            self.assertNotIn("exibicao", config)
            self.assertTrue(config["erro"])

    def test_valida_configuracao_no_admin(self):
        self.bloco.configuracao = {"exibicao_slug": "nao-existe"}
        with self.assertRaises(ValidationError):
            self.bloco.full_clean()

    def test_exibicao_privada_em_pagina_publica(self):
        secao = PaginaSecao.objects.create(pagina=self.publica, ordem=1)
        bloco = BlocoConteudo(secao=secao, ordem=1, tipo="exibicao", configuracao={"exibicao_slug": "produtos"})
        with self.assertRaises(ValidationError):
            bloco.full_clean()
        bloco.save()
        self.assertIn("não é pública", self._bloco("/estoque/vitrine/")["config"]["erro"])
        Exibicao.objects.filter(slug="produtos").update(publica=True)
        bloco.full_clean()


def _dar_permissao(usuario, codename_completo):
    """Concede 'app_label.codename' ao usuário e devolve o usuário recarregado (cache de permissões)."""
    app_label, codename = codename_completo.split(".")
    usuario.user_permissions.add(Permission.objects.get(content_type__app_label=app_label, codename=codename))
    return get_user_model().objects.get(pk=usuario.pk)


class PermissoesTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x")
        app = Aplicacao.objects.create(slug="painel", nome="Painel", descricao_barra_titulo="PCI")
        cls.restrita = Pagina.objects.create(aplicacao=app, slug="restrita", titulo="Restrita", permissao="auth.view_user")
        cls.livre = Pagina.objects.create(aplicacao=app, slug="livre", titulo="Livre")

    def test_codename_valido_passa(self):
        validar_codename("auth.view_user")
        validar_codename("")

    def test_codename_sem_ponto_e_invalido(self):
        with self.assertRaises(ValidationError):
            validar_codename("view_user")

    def test_codename_inexistente_e_invalido(self):
        with self.assertRaises(ValidationError):
            validar_codename("auth.voar")

    def test_pode_ver_pagina(self):
        self.assertTrue(pode_ver_pagina(self.usuario, self.livre))
        self.assertFalse(pode_ver_pagina(self.usuario, self.restrita))
        self.assertTrue(pode_ver_pagina(_dar_permissao(self.usuario, "auth.view_user"), self.restrita))

    def test_superusuario_ve_tudo(self):
        chefe = get_user_model().objects.create_superuser("chefe", "c@exemplo.com", "x")
        self.assertTrue(pode_ver_pagina(chefe, self.restrita))

    def test_anonimo_nao_ve_pagina_restrita(self):
        self.assertFalse(pode_ver_pagina(AnonymousUser(), self.restrita))

    def test_usuario_inativo_com_permissao_nao_ve(self):
        usuario = _dar_permissao(self.usuario, "auth.view_user")
        usuario.is_active = False
        usuario.save()
        usuario = get_user_model().objects.get(pk=usuario.pk)
        self.assertFalse(pode_ver_pagina(usuario, self.restrita))

    def test_pagina_publica_ve_mesmo_com_permissao_gravada(self):
        Pagina.objects.filter(pk=self.restrita.pk).update(publica=True)
        self.restrita.refresh_from_db()
        self.assertTrue(pode_ver_pagina(AnonymousUser(), self.restrita))


class ValidacaoCascaTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.app = Aplicacao.objects.create(slug="painel", nome="Painel", descricao_barra_titulo="PCI")
        cls.pagina = Pagina.objects.create(aplicacao=cls.app, slug="inicio", titulo="Início")
        cls.menu = Menu.objects.create(aplicacao=cls.app, titulo="Principal")

    def test_pagina_publica_nao_pode_ter_permissao(self):
        pagina = Pagina(aplicacao=self.app, slug="x", titulo="X", publica=True, permissao="auth.view_user")
        with self.assertRaises(ValidationError) as erro:
            pagina.full_clean()
        self.assertIn("permissao", erro.exception.message_dict)

    def test_pagina_com_permissao_inexistente(self):
        pagina = Pagina(aplicacao=self.app, slug="x", titulo="X", permissao="auth.voar")
        with self.assertRaises(ValidationError) as erro:
            pagina.full_clean()
        self.assertIn("permissao", erro.exception.message_dict)

    def test_um_menu_ativo_por_local(self):
        Menu(aplicacao=self.app, titulo="Registrar", local="registrar").full_clean()
        with self.assertRaises(ValidationError) as erro:
            Menu(aplicacao=self.app, titulo="Outro principal").full_clean()
        self.assertIn("local", erro.exception.message_dict)

    def test_menu_inativo_no_mesmo_local_passa(self):
        Menu(aplicacao=self.app, titulo="Rascunho", ativo=False).full_clean()

    def test_menu_salvo_validado_de_novo_passa(self):
        self.menu.full_clean()

    def test_no_maximo_quatro_atalhos(self):
        for i in range(4):
            MenuItem.objects.create(menu=self.menu, titulo=f"A{i}", url_externa=f"/a{i}/", fixo_celular=True)
        quinto = MenuItem(menu=self.menu, titulo="A4", url_externa="/a4/", fixo_celular=True)
        with self.assertRaises(ValidationError) as erro:
            quinto.full_clean()
        self.assertIn("fixo_celular", erro.exception.message_dict)

    def test_atalho_precisa_de_link_e_ser_de_topo(self):
        grupo = MenuItem.objects.create(menu=self.menu, titulo="Grupo")
        with self.assertRaises(ValidationError) as erro:
            MenuItem(menu=self.menu, titulo="Sem link", fixo_celular=True).full_clean()
        self.assertIn("fixo_celular", erro.exception.message_dict)
        with self.assertRaises(ValidationError) as erro:
            MenuItem(menu=self.menu, menu_pai=grupo, titulo="Filho", url_externa="/f/", fixo_celular=True).full_clean()
        self.assertIn("fixo_celular", erro.exception.message_dict)

    def test_item_com_pagina_usa_a_permissao_da_pagina(self):
        restrita = Pagina.objects.create(aplicacao=self.app, slug="com-permissao", titulo="R", permissao="auth.view_user")
        item = MenuItem(menu=self.menu, titulo="I", pagina=restrita, permissao="auth.view_user")
        with self.assertRaises(ValidationError) as erro:
            item.full_clean()
        self.assertIn("permissao", erro.exception.message_dict)

    def test_pagina_sem_permissao_aceita_permissao_no_item(self):
        # Página que abre offline (o SW só guarda as sem permissão): a permissão fica no item.
        livre = Pagina.objects.create(aplicacao=self.app, slug="offline", titulo="O")
        MenuItem(menu=self.menu, titulo="I", pagina=livre, permissao="auth.view_user").full_clean()

    def test_url_do_item_aceita(self):
        for valor in ["", "/produtos/voz/", "http://x.com", "https://x.com/a", "HTTPS://x"]:
            validar_url_do_item(valor)

    def test_url_do_item_recusa(self):
        for valor in ["javascript:alert(1)", "//host/x", "mailto:a@b.c", "produtos/voz", "ftp://x"]:
            with self.assertRaises(ValidationError, msg=valor):
                validar_url_do_item(valor)

    def test_url_maiuscula_e_externa(self):
        self.assertTrue(MenuItem(menu=self.menu, titulo="S", url_externa="HTTPS://x").is_externo)

    def test_migracao_desativa_menus_duplicados(self):
        migracao = importlib.import_module("paginas_pci.migrations.0006_casca_celular")
        outra = Aplicacao.objects.create(slug="outra", nome="Outra", descricao_barra_titulo="PCI")
        b = Menu.objects.create(aplicacao=self.app, titulo="Zeta")
        c = Menu.objects.create(aplicacao=self.app, titulo="Alfa")
        d = Menu.objects.create(aplicacao=outra, titulo="Unico")
        e = Menu.objects.create(aplicacao=self.app, titulo="Inativo", ativo=False)
        migracao.desativar_menus_duplicados(apps_globais, None)
        ativos = set(Menu.objects.filter(ativo=True).values_list("pk", flat=True))
        self.assertEqual(ativos, {c.pk, d.pk})
        self.assertFalse(Menu.objects.get(pk=self.menu.pk).ativo)
        self.assertFalse(Menu.objects.get(pk=e.pk).ativo)

    def test_url_externa_so_abre_em_nova_aba_se_for_http(self):
        self.assertTrue(MenuItem(menu=self.menu, titulo="S", url_externa="https://ifsuldeminas.edu.br").is_externo)
        self.assertFalse(MenuItem(menu=self.menu, titulo="V", url_externa="/produtos/voz/").is_externo)


@override_settings(PAGINAS_PCI_MODELS_PERMITIDOS=["auth.User"])
class PermissaoDaPaginaTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x")
        app = Aplicacao.objects.create(slug="painel", nome="Painel", descricao_barra_titulo="PCI")
        pagina = Pagina.objects.create(aplicacao=app, slug="restrita", titulo="Restrita", permissao="auth.view_user")
        secao = PaginaSecao.objects.create(pagina=pagina, ordem=1)
        cls.kpi = BlocoConteudo.objects.create(secao=secao, ordem=1, tipo="kpi", configuracao={"auto_model": "auth.User"})
        BlocoAcao.objects.create(bloco=cls.kpi, rotulo="Salvar", tipo_acao="datasource", url_destino="ds_perm_salvar")
        registry.register_datasource("ds_perm_salvar")(lambda request, config: {"ok": True})

    def setUp(self):
        self.client.force_login(self.usuario)

    def _acao(self):
        return self.client.post(
            f"/api/paginas/acao/{self.kpi.pk}/", {"acao": "ds_perm_salvar", "dados": {}}, content_type="application/json",
        )

    def test_sem_permissao_tudo_403(self):
        self.assertEqual(self.client.get("/painel/restrita/").status_code, 403)
        self.assertEqual(self.client.get("/api/paginas/painel/paginas/restrita/").status_code, 403)
        self.assertEqual(self.client.get(f"/api/paginas/dados/{self.kpi.pk}/").status_code, 403)
        self.assertEqual(self._acao().status_code, 403)

    def test_403_nao_vai_para_o_cache_do_sw(self):
        self.assertNotIn("X-Paginas-PCI", self.client.get("/painel/restrita/"))

    def test_pagina_restrita_offline_tem_a_marca_do_sw_para_quem_pode(self):
        _dar_permissao(self.usuario, "auth.view_user")
        resposta = self.client.get("/painel/restrita/")
        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta["X-Paginas-PCI"], "1")

    def test_pagina_so_online_nao_tem_a_marca_do_sw(self):
        _dar_permissao(self.usuario, "auth.view_user")
        Pagina.objects.filter(slug="restrita").update(disponivel_offline=False)
        resposta = self.client.get("/painel/restrita/")
        self.assertEqual(resposta.status_code, 200)
        self.assertNotIn("X-Paginas-PCI", resposta)

    def test_json_da_pagina_traz_a_permissao_e_os_dias_offline(self):
        _dar_permissao(self.usuario, "auth.view_user")
        dados = _dados_do_shell(self.client.get("/painel/restrita/"))
        self.assertEqual(dados["pagina"]["permissao"], "auth.view_user")
        self.assertEqual(dados["offline_dias"], 7)
        with self.settings(PAGINAS_PCI_OFFLINE_DIAS=0):
            self.assertEqual(_dados_do_shell(self.client.get("/painel/restrita/"))["offline_dias"], 0)

    def test_indice_e_manifest_do_sw_so_com_as_restritas_que_o_usuario_pode(self):
        app = Aplicacao.objects.get(slug="painel")
        Pagina.objects.create(aplicacao=app, slug="livre", titulo="Livre")
        Pagina.objects.create(aplicacao=app, slug="so-online", titulo="Só online", disponivel_offline=False)
        self.assertEqual(self.client.get("/api/paginas/sw-manifest/").json()["paginas"], ["/painel/livre/"])
        self.assertEqual(self.client.get("/api/paginas/sw-manifest/painel/").json()["paginas"][:-1], ["/painel/livre/"])
        _dar_permissao(self.usuario, "auth.view_user")
        self.assertEqual(
            self.client.get("/api/paginas/sw-manifest/").json()["paginas"], ["/painel/livre/", "/painel/restrita/"],
        )
        self.assertEqual(
            self.client.get("/api/paginas/sw-manifest/painel/").json()["paginas"][:-1],
            ["/painel/livre/", "/painel/restrita/"],
        )

    def test_sw_separa_as_restritas_sem_expor_a_permissao(self):
        Pagina.objects.create(aplicacao=Aplicacao.objects.get(slug="painel"), slug="livre", titulo="Livre")
        Pagina.objects.create(
            aplicacao=Aplicacao.objects.get(slug="painel"), slug="so-online", titulo="Só online", disponivel_offline=False,
        )
        corpo = self.client.get("/paginas-pci-sw.js").content.decode()
        self.assertIn('const caminhosPaginas = new Set(["/painel/livre/"])', corpo)
        self.assertIn('const caminhosRestritos = new Set(["/painel/restrita/"])', corpo)
        self.assertNotIn("auth.view_user", corpo)
        self.assertNotIn("/painel/so-online/", corpo)

    def test_sw_apaga_do_cache_o_que_voltar_401_403_404(self):
        corpo = self.client.get("/paginas-pci-sw.js").content.decode()
        self.assertIn("[401, 403, 404].includes(response.status)", corpo)
        self.assertIn("cache.delete(event.request", corpo)

    def test_sw_descarta_o_corpo_das_respostas_que_nao_guarda(self):
        """Corpo não lido prende a rede do SW no Chrome: o install nunca terminava (PWA sem offline)."""
        corpo = self.client.get("/paginas-pci-sw.js").content.decode()
        self.assertIn("response?.body?.cancel()", corpo)
        self.assertEqual(corpo.count("else descartar(r);"), 2)  # assets e páginas do pré-cache
        self.assertEqual(corpo.count("event.waitUntil(rede.then(descartar))"), 2)  # cópia servida no lugar da rede

    def test_sw_install_nao_espera_o_pre_cache_para_sempre(self):
        corpo = self.client.get("/paginas-pci-sw.js").content.decode()
        self.assertIn("const LIMITE_INSTALL_MS = 30000;", corpo)
        self.assertIn("event.waitUntil(Promise.race([", corpo)

    def test_sw_offline_diz_sem_acesso_quando_a_restrita_nao_e_do_usuario(self):
        """Offline, restrita fora do índice do usuário atual = sem acesso, não "ainda não foi salva"."""
        corpo = self.client.get("/paginas-pci-sw.js").content.decode()
        # O pré-cache guarda o índice do usuário; a troca de dono o apaga junto com as restritas.
        self.assertIn("await guardarIndice(cache, indice.paginas || [])", corpo)
        self.assertIn("pedidos.push(new Request(CHAVE_INDICE))", corpo)
        self.assertIn("paginaOffline(await semAcesso(event.request))", corpo)
        self.assertIn("Você não tem acesso a esta página.", corpo)

    def test_lista_de_paginas_so_com_as_permitidas(self):
        self.assertEqual(self.client.get("/api/paginas/painel/").json(), [])
        _dar_permissao(self.usuario, "auth.view_user")
        self.assertEqual([p["slug"] for p in self.client.get("/api/paginas/painel/").json()], ["restrita"])

    def test_lista_de_paginas_superusuario_ve_restrita(self):
        self.client.force_login(get_user_model().objects.create_superuser("chefe", "c@exemplo.com", "x"))
        self.assertEqual([p["slug"] for p in self.client.get("/api/paginas/painel/").json()], ["restrita"])

    def test_com_permissao_libera(self):
        _dar_permissao(self.usuario, "auth.view_user")
        self.assertEqual(self.client.get("/painel/restrita/").status_code, 200)
        self.assertEqual(self.client.get("/api/paginas/painel/paginas/restrita/").status_code, 200)
        self.assertEqual(self.client.get(f"/api/paginas/dados/{self.kpi.pk}/").status_code, 200)
        self.assertEqual(self._acao().status_code, 201)

    def test_superusuario_libera(self):
        self.client.force_login(get_user_model().objects.create_superuser("chefe", "c@exemplo.com", "x"))
        self.assertEqual(self.client.get("/painel/restrita/").status_code, 200)


class SerializacaoMenuTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x")
        app = Aplicacao.objects.create(slug="painel", nome="Painel", descricao_barra_titulo="PCI")
        cls.inicio = Pagina.objects.create(aplicacao=app, slug="inicio", titulo="Início", ordem=0)
        restrita = Pagina.objects.create(aplicacao=app, slug="restrita", titulo="Restrita", permissao="auth.view_user", ordem=1)
        principal = Menu.objects.create(aplicacao=app, titulo="Principal")
        MenuItem.objects.create(menu=principal, titulo="Início", pagina=cls.inicio, fixo_celular=True)
        MenuItem.objects.create(menu=principal, titulo="Restrita", pagina=restrita, ordem=1)
        MenuItem.objects.create(menu=principal, titulo="Voz", url_externa="/voz/", permissao="auth.add_user", ordem=2)
        offline = Pagina.objects.create(aplicacao=app, slug="offline", titulo="Offline", ordem=2)
        MenuItem.objects.create(menu=principal, titulo="Offline", pagina=offline, permissao="auth.change_user", ordem=3)
        registrar = Menu.objects.create(aplicacao=app, titulo="Registrar", local="registrar")
        MenuItem.objects.create(menu=registrar, titulo="Pesagem", url_externa="/pesagem/")

    def setUp(self):
        self.client.force_login(self.usuario)

    def test_menus_com_permissao_e_atalho(self):
        dados = _dados_do_shell(self.client.get("/painel/inicio/"))
        itens = {i["titulo"]: i for i in dados["menus"]["principal"]["itens"]}
        self.assertEqual(itens["Início"]["permissao"], "")
        self.assertTrue(itens["Início"]["fixo_celular"])
        self.assertEqual(itens["Restrita"]["permissao"], "auth.view_user")  # herdada da página
        self.assertEqual(itens["Voz"]["permissao"], "auth.add_user")
        self.assertEqual(itens["Offline"]["permissao"], "auth.change_user")  # do item: a página não tem
        self.assertFalse(itens["Voz"]["externo"])
        self.assertEqual([i["titulo"] for i in dados["menus"]["registrar"]["itens"]], ["Pesagem"])

    def test_api_menu_devolve_o_principal(self):
        titulos = [i["titulo"] for i in self.client.get("/api/paginas/painel/menu/").json()["itens"]]
        self.assertEqual(titulos, ["Início", "Restrita", "Voz", "Offline"])


def contexto_de_teste(request):
    return {"rotulo": "Almoxarifado", "opcoes": [{"rotulo": "Almoxarifado", "url": "/setor/1/", "ativo": True}]}


def contexto_que_quebra(request):
    raise RuntimeError("banco fora")


class ApiEuTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x", first_name="Ana", last_name="Souza")

    def test_exige_login(self):
        self.assertIn(self.client.get("/api/paginas/eu/").status_code, (401, 403))

    def test_campos_e_sem_cache(self):
        usuario = _dar_permissao(self.usuario, "auth.view_user")
        self.client.force_login(usuario)
        response = self.client.get("/api/paginas/eu/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertEqual(response.json(), {
            "nome": "Ana Souza",
            "superusuario": False,
            "permissoes": ["auth.view_user"],
            "contexto": None,
            "url_sair": "",
        })

    def test_superusuario(self):
        self.client.force_login(get_user_model().objects.create_superuser("chefe", "c@exemplo.com", "x"))
        dados = self.client.get("/api/paginas/eu/").json()
        self.assertTrue(dados["superusuario"])
        self.assertEqual(dados["permissoes"], [])
        self.assertEqual(dados["nome"], "chefe")

    @override_settings(PAGINAS_PCI_CONTEXTO="paginas_pci.tests.contexto_de_teste", PAGINAS_PCI_URL_SAIR="paginas-csrf")
    def test_gancho_de_contexto_e_url_de_sair(self):
        self.client.force_login(self.usuario)
        dados = self.client.get("/api/paginas/eu/").json()
        self.assertEqual(dados["contexto"]["rotulo"], "Almoxarifado")
        self.assertEqual(dados["url_sair"], "/api/paginas/csrf/")

    @override_settings(PAGINAS_PCI_CONTEXTO="paginas_pci.tests.contexto_que_quebra")
    def test_gancho_com_erro_vira_null(self):
        self.client.force_login(self.usuario)
        with self.assertLogs("paginas_pci.views", level="ERROR"):
            dados = self.client.get("/api/paginas/eu/").json()
        self.assertIsNone(dados["contexto"])


class MenuDuplicadoNoLocalTests(TestCase):
    def test_primeiro_menu_ativo_do_local_vence(self):
        usuario = get_user_model().objects.create_user("bia", "bia@exemplo.com", "x")
        app = Aplicacao.objects.create(slug="painel", nome="Painel", descricao_barra_titulo="PCI")
        Pagina.objects.create(aplicacao=app, slug="inicio", titulo="Início", ordem=0)
        Menu.objects.create(aplicacao=app, titulo="A", local="principal")
        Menu.objects.create(aplicacao=app, titulo="B", local="principal")
        self.client.force_login(usuario)
        dados = _dados_do_shell(self.client.get("/painel/inicio/"))
        self.assertEqual(dados["menus"]["principal"]["titulo"], "A")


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
    with mock.patch.dict(sys.modules, falsos), mock.patch("paginas_pci.permissoes._pci_auth_ativo", return_value=True):
        yield


class PciAuthTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x", first_name="Ana")
        cls.app = Aplicacao.objects.create(slug="painel", nome="Painel", descricao_barra_titulo="PCI")
        cls.restrita = Pagina.objects.create(aplicacao=cls.app, slug="restrita", titulo="Restrita", permissao="auth.view_user")

    def test_validacao_catalogo_vazio(self):
        with pci_auth_falso():
            validar_codename("produto.ver")
            validar_codename("")
            for invalido in ("produto", "Produto.Ver", "produto.ver.x"):
                with self.assertRaises(ValidationError, msg=invalido):
                    validar_codename(invalido)

    def test_validacao_catalogo_cheio(self):
        with pci_auth_falso(catalogo=["produto.ver"]):
            validar_codename("produto.ver")
            with self.assertRaises(ValidationError):
                validar_codename("produto.criar")

    def test_mensagem_diz_o_formato_do_modo(self):
        with pci_auth_falso(), self.assertRaisesMessage(ValidationError, "dominio.acao"):
            validar_codename("produto")

    def test_pode_ver_pagina_segue_o_pode_do_pci_auth(self):
        with pci_auth_falso():
            self.assertFalse(pode_ver_pagina(self.usuario, self.restrita))
        with pci_auth_falso(permitidos=["auth.view_user"]):
            self.assertTrue(pode_ver_pagina(self.usuario, self.restrita))
            self.assertFalse(pode_ver_pagina(AnonymousUser(), self.restrita))

    def test_pagina_e_api_403_e_200(self):
        self.client.force_login(self.usuario)
        with pci_auth_falso():
            self.assertEqual(self.client.get("/painel/restrita/").status_code, 403)
            self.assertEqual(self.client.get("/api/paginas/painel/paginas/restrita/").status_code, 403)
        with pci_auth_falso(permitidos=["auth.view_user"]):
            self.assertEqual(self.client.get("/painel/restrita/").status_code, 200)
            self.assertEqual(self.client.get("/api/paginas/painel/paginas/restrita/").status_code, 200)

    def test_permissoes_do_usuario_exigir_desligado_ve_tudo(self):
        with pci_auth_falso(catalogo=["produto.ver"], exigir=False):
            self.assertEqual(permissoes_do_usuario(self.usuario), (True, []))

    def test_permissoes_do_usuario_exigir_ligado_filtra_catalogo(self):
        with pci_auth_falso(permitidos=["produto.ver", "fora.catalogo"], catalogo=["produto.criar", "produto.ver"]):
            self.assertEqual(permissoes_do_usuario(self.usuario), (False, ["produto.ver"]))

    def test_api_eu_exigir_desligado(self):
        self.client.force_login(self.usuario)
        with pci_auth_falso(catalogo=["produto.ver"], exigir=False):
            dados = self.client.get("/api/paginas/eu/").json()
        self.assertTrue(dados["superusuario"])
        self.assertEqual(dados["permissoes"], [])

    def test_api_eu_exigir_ligado(self):
        self.client.force_login(self.usuario)
        with pci_auth_falso(permitidos=["produto.ver"], catalogo=["produto.criar", "produto.ver"]):
            dados = self.client.get("/api/paginas/eu/").json()
        self.assertFalse(dados["superusuario"])
        self.assertEqual(dados["permissoes"], ["produto.ver"])

    def test_api_eu_superusuario_com_exigir_ligado(self):
        self.client.force_login(get_user_model().objects.create_superuser("chefe", "c@exemplo.com", "x"))
        with pci_auth_falso(catalogo=["produto.ver"]):
            dados = self.client.get("/api/paginas/eu/").json()
        self.assertEqual((dados["superusuario"], dados["permissoes"]), (True, []))
