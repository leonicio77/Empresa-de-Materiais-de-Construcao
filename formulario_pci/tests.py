"""
Testes do formulario_pci. Rode na app hospedeira com:
    python manage.py test formulario_pci
"""

import uuid
from datetime import timedelta
from io import StringIO
import contextlib
import sys
import types
from unittest import mock

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.urls import NoReverseMatch, reverse
from django.utils import timezone

from formulario_pci.models import EnvioProcessado, Formulario, FormularioCampo
from formulario_pci import registry
from formulario_pci.gravacao import OPCAO_INDISPONIVEL
from formulario_pci.registry import register_form_handler, register_options_filter
from formulario_pci.schema import FormularioIndisponivel, formulario_para_embutir, schema_do_formulario


@override_settings(FORMULARIO_PCI_MODELS_PERMITIDOS=["auth.User"])
class SchemaTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.formulario = Formulario.objects.create(
            slug="cadastro-usuario",
            nome="Cadastro de usuário",
            auto_model="auth.User",
            campos_auto=["username", "email", "first_name", "is_active"],
            publica=True,
        )
        FormularioCampo.objects.create(formulario=cls.formulario, nome="first_name", label="Nome", obrigatorio=True)
        FormularioCampo.objects.create(formulario=cls.formulario, nome="is_active", visivel=False)

    def test_schema_funde_introspeccao_com_overrides(self):
        schema = schema_do_formulario(self.formulario)
        self.assertEqual(schema["nested"], [])
        campos = {c["name"]: c for c in schema["fields"]}
        self.assertEqual(list(campos), ["username", "email", "first_name"])  # is_active invisível
        self.assertEqual(campos["email"]["type"], "email")
        self.assertEqual(campos["first_name"]["label"], "Nome")
        self.assertTrue(campos["first_name"]["required"])

    def test_override_qrcode_sai_no_schema_com_config(self):
        FormularioCampo.objects.create(
            formulario=self.formulario, nome="username", tipo="qrcode", config={"readOnly": True},
        )
        campos = {c["name"]: c for c in schema_do_formulario(self.formulario)["fields"]}
        self.assertEqual(campos["username"]["type"], "qrcode")
        self.assertEqual(campos["username"]["config"], {"readOnly": True})
        self.assertEqual(campos["email"]["config"], {})

    def test_embutir_devolve_schema_e_url_de_submit(self):
        embutido = formulario_para_embutir("cadastro-usuario")
        self.assertEqual(embutido["slug"], "cadastro-usuario")
        self.assertEqual(embutido["nome"], "Cadastro de usuário")
        self.assertEqual(embutido["submit_url"], "/api/formularios/cadastro-usuario/submit/")
        self.assertEqual(embutido["schema"], schema_do_formulario(self.formulario))

    def test_embutir_formulario_inexistente_ou_inativo(self):
        Formulario.objects.create(slug="inativo", nome="Inativo", auto_model="auth.User", ativo=False)
        for slug in ("nao-existe", "inativo"):
            with self.assertRaises(FormularioIndisponivel):
                formulario_para_embutir(slug)

    def test_embutir_exigindo_publico_recusa_formulario_privado(self):
        Formulario.objects.filter(pk=self.formulario.pk).update(publica=False)
        with self.assertRaises(FormularioIndisponivel):
            formulario_para_embutir("cadastro-usuario", exigir_publico=True)
        self.assertEqual(formulario_para_embutir("cadastro-usuario")["slug"], "cadastro-usuario")

    @override_settings(FORMULARIO_PCI_MODELS_PERMITIDOS=[])
    def test_embutir_model_fora_da_whitelist_nao_vaza_detalhes(self):
        with self.assertRaises(FormularioIndisponivel) as ctx:
            formulario_para_embutir("cadastro-usuario")
        self.assertNotIn("whitelist", str(ctx.exception))

    def test_formulario_so_e_renderizado_pelo_paginas(self):
        # Sem página avulsa nem API pública de schema: o schema só chega ao
        # navegador embutido num bloco do paginas_pci.
        for nome in ("formulario-demo", "formulario-schema"):
            with self.assertRaises(NoReverseMatch):
                reverse(nome, kwargs={"slug": "cadastro-usuario"})
        self.assertEqual(self.client.get("/formularios/cadastro-usuario/").status_code, 404)
        self.assertEqual(self.client.get("/api/formularios/cadastro-usuario/schema/").status_code, 404)

    def test_submit_salva_no_auto_model(self):
        resposta = self.client.post(
            "/api/formularios/cadastro-usuario/submit/",
            {"username": "ana", "email": "ana@exemplo.com", "first_name": "Ana"},
            content_type="application/json",
        )
        self.assertEqual(resposta.status_code, 201)
        self.assertTrue(get_user_model().objects.filter(username="ana", first_name="Ana").exists())


@override_settings(FORMULARIO_PCI_MODELS_PERMITIDOS=["auth.User"])
class IdempotenciaTests(TestCase):
    URL = "/api/formularios/cadastro-usuario/submit/"

    @classmethod
    def setUpTestData(cls):
        cls.formulario = Formulario.objects.create(
            slug="cadastro-usuario",
            nome="Cadastro",
            auto_model="auth.User",
            campos_auto=["username", "first_name"],
            publica=True,
        )

    def enviar(self, dados, chave=None, url=None):
        extra = {} if chave is None else {"HTTP_IDEMPOTENCY_KEY": str(chave)}
        return self.client.post(url or self.URL, dados, content_type="application/json", **extra)

    def test_sem_chave_mantem_o_comportamento_atual(self):
        resposta = self.enviar({"username": "ana"})
        self.assertEqual(resposta.status_code, 201)
        self.assertFalse(EnvioProcessado.objects.exists())

    def test_mesma_chave_grava_uma_vez_e_repete_a_resposta(self):
        chave = uuid.uuid4()
        primeira = self.enviar({"username": "ana"}, chave)
        segunda = self.enviar({"username": "ana"}, chave)

        self.assertEqual(primeira.status_code, 201)
        self.assertFalse(primeira.has_header("Idempotent-Replay"))
        # Sem checar a chave antes da validação, a segunda falharia com "já existe".
        self.assertEqual(segunda.status_code, 201)
        self.assertEqual(segunda.json(), primeira.json())
        self.assertEqual(segunda["Idempotent-Replay"], "true")
        self.assertEqual(get_user_model().objects.filter(username="ana").count(), 1)
        self.assertTrue(EnvioProcessado.objects.filter(chave=chave, status=201).exists())

    def test_erro_de_validacao_nao_registra_a_chave(self):
        chave = uuid.uuid4()
        self.assertEqual(self.enviar({"username": ""}, chave).status_code, 400)
        self.assertFalse(EnvioProcessado.objects.exists())

        self.assertEqual(self.enviar({"username": "ana"}, chave).status_code, 201)

    def test_excecao_no_handler_desfaz_tudo_e_nao_vaza_detalhes(self):
        chamadas = []

        @register_form_handler("teste_falha_na_primeira")
        def _handler(dados, request):
            get_user_model().objects.create(username=dados["username"])
            chamadas.append(1)
            if len(chamadas) == 1:
                raise RuntimeError("segredo interno")
            return {"ok": True}

        Formulario.objects.filter(pk=self.formulario.pk).update(handler="teste_falha_na_primeira")
        chave = uuid.uuid4()

        with self.assertLogs("formulario_pci.views", level="ERROR"):
            primeira = self.enviar({"username": "ana"}, chave)
        self.assertEqual(primeira.status_code, 500)
        self.assertNotIn("segredo", primeira.content.decode())
        self.assertFalse(get_user_model().objects.filter(username="ana").exists())
        self.assertFalse(EnvioProcessado.objects.exists())

        segunda = self.enviar({"username": "ana"}, chave)
        self.assertEqual(segunda.status_code, 201)
        self.assertEqual(segunda.json(), {"ok": True})

    def test_chave_de_outro_formulario_ou_de_outro_usuario_da_409(self):
        chave = uuid.uuid4()
        self.enviar({"username": "ana"}, chave)
        Formulario.objects.create(
            slug="outro", nome="Outro", auto_model="auth.User", campos_auto=["username"], publica=True,
        )

        resposta = self.enviar({"username": "bia"}, chave, url="/api/formularios/outro/submit/")
        self.assertEqual(resposta.status_code, 409)

        self.client.force_login(get_user_model().objects.create_user("carlos", password="x"))
        self.assertEqual(self.enviar({"username": "bia"}, chave).status_code, 409)
        self.assertFalse(get_user_model().objects.filter(username="bia").exists())

    def test_chave_em_processamento_da_409(self):
        chave = uuid.uuid4()
        EnvioProcessado.objects.create(chave=chave, formulario=self.formulario, status=None)
        resposta = self.enviar({"username": "ana"}, chave)
        self.assertEqual(resposta.status_code, 409)
        self.assertEqual(resposta.json(), {"erro": "Envio em processamento."})

    def test_chave_invalida(self):
        resposta = self.enviar({"username": "ana"}, "nao-e-uuid")
        self.assertEqual(resposta.status_code, 400)
        self.assertEqual(resposta.json(), {"erro": "Idempotency-Key inválida."})


class LimpezaEnviosTests(TestCase):
    @override_settings(FORMULARIO_PCI_IDEMPOTENCIA_DIAS=30)
    def test_apaga_so_os_registros_vencidos(self):
        formulario = Formulario.objects.create(slug="f", nome="F", auto_model="auth.User")
        velho = EnvioProcessado.objects.create(chave=uuid.uuid4(), formulario=formulario, status=201)
        novo = EnvioProcessado.objects.create(chave=uuid.uuid4(), formulario=formulario, status=201)
        EnvioProcessado.objects.filter(pk=velho.pk).update(criado_em=timezone.now() - timedelta(days=31))

        saida = StringIO()
        call_command("limpar_envios_processados", stdout=saida)

        self.assertEqual(list(EnvioProcessado.objects.values_list("pk", flat=True)), [novo.pk])
        self.assertIn("1 registro", saida.getvalue())


@override_settings(FORMULARIO_PCI_MODELS_PERMITIDOS=["auth.Permission", "auth.User", "admin.LogEntry"])
class RelacoesTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.permissao = Formulario.objects.create(
            slug="permissao", nome="Permissão", auto_model="auth.Permission",
            campos_auto=["name", "content_type", "codename"], publica=True,
        )
        cls.usuario = Formulario.objects.create(
            slug="usuario", nome="Usuário", auto_model="auth.User",
            campos_auto=["username", "groups"], publica=True,
        )
        cls.grupos = [Group.objects.create(name=n) for n in ("Almoxarifado", "Compras", "Diretoria")]

    def opcoes(self, slug="permissao", campo="content_type", **params):
        return self.client.get(f"/api/formularios/{slug}/opcoes/{campo}/", params)

    # ── Schema ──

    def test_fk_entra_como_picker_com_endpoint(self):
        campos = {c["name"]: c for c in schema_do_formulario(self.permissao)["fields"]}
        self.assertEqual(campos["content_type"]["type"], "picker")
        self.assertEqual(campos["content_type"]["fk"], {
            "endpoint": "/api/formularios/permissao/opcoes/content_type/", "labelField": "label",
        })
        self.assertIsNone(campos["content_type"]["options"])
        self.assertTrue(campos["content_type"]["required"])

    def test_m2m_entra_como_multi(self):
        campos = {c["name"]: c for c in schema_do_formulario(self.usuario)["fields"]}
        self.assertEqual(campos["groups"]["type"], "multi")
        self.assertEqual(campos["groups"]["fk"]["endpoint"], "/api/formularios/usuario/opcoes/groups/")
        self.assertFalse(campos["groups"]["required"])

    def test_choices_viram_picker_com_opcoes_fixas(self):
        formulario = Formulario.objects.create(slug="log", nome="Log", auto_model="admin.LogEntry", campos_auto=["action_flag"])
        campo = schema_do_formulario(formulario)["fields"][0]
        self.assertEqual(campo["type"], "picker")
        self.assertIsNone(campo["fk"])
        self.assertEqual(campo["options"][0], {"value": 1, "label": "Addition"})

    # ── Endpoint de opções ──

    def test_lista_opcoes_completa(self):
        resposta = self.opcoes(slug="usuario", campo="groups")
        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta["Cache-Control"], "no-store")
        self.assertEqual(resposta.json(), {
            "opcoes": [{"value": g.pk, "label": g.name} for g in self.grupos], "completo": True,
        })

    def test_busca_por_texto_e_por_id(self):
        nomes = lambda r: [o["label"] for o in r.json()["opcoes"]]
        self.assertEqual(nomes(self.opcoes(slug="usuario", campo="groups", busca="compr")), ["Compras"])
        resposta = self.opcoes(slug="usuario", campo="groups", busca=str(self.grupos[2].pk))
        self.assertIn("Diretoria", nomes(resposta))
        self.assertFalse(resposta.json()["completo"])

    def test_ids_devolve_os_rotulos_pedidos(self):
        ids = f"{self.grupos[0].pk},{self.grupos[2].pk},nao-e-id"
        resposta = self.opcoes(slug="usuario", campo="groups", ids=ids)
        self.assertEqual([o["label"] for o in resposta.json()["opcoes"]], ["Almoxarifado", "Diretoria"])

    def test_limite(self):
        dados = self.opcoes(limite=2).json()
        self.assertEqual(len(dados["opcoes"]), 2)
        self.assertFalse(dados["completo"])
        self.assertEqual(len(self.opcoes(limite=100000).json()["opcoes"]), min(200, ContentType.objects.count()))

    def test_campo_fora_do_schema_ou_nao_relacional_da_404(self):
        self.assertEqual(self.opcoes(campo="codename").status_code, 404)
        self.assertEqual(self.opcoes(slug="usuario", campo="user_permissions").status_code, 404)
        FormularioCampo.objects.create(formulario=self.permissao, nome="content_type", visivel=False)
        self.assertEqual(self.opcoes().status_code, 404)

    def test_formulario_privado_exige_login(self):
        Formulario.objects.filter(pk=self.permissao.pk).update(publica=False)
        self.assertEqual(self.opcoes().status_code, 401)

    def test_respeita_limit_choices_to(self):
        campo = Permission._meta.get_field("content_type")
        with mock.patch.object(campo, "get_limit_choices_to", return_value={"app_label": "auth"}):
            rotulos = {o["label"] for o in self.opcoes().json()["opcoes"]}
        self.assertEqual(rotulos, {str(ct) for ct in ContentType.objects.filter(app_label="auth")})

    def test_filtro_registrado_vale_na_lista_e_no_submit(self):
        @register_options_filter("permissao", "content_type")
        def _so_auth(queryset, request):
            return queryset.filter(app_label="auth")

        self.addCleanup(registry._filtros_opcoes.pop, ("permissao", "content_type"), None)
        rotulos = {o["label"] for o in self.opcoes().json()["opcoes"]}
        self.assertEqual(rotulos, {str(ct) for ct in ContentType.objects.filter(app_label="auth")})

        fora = ContentType.objects.exclude(app_label="auth").first()
        resposta = self.client.post(
            "/api/formularios/permissao/submit/",
            {"name": "X", "codename": "x", "content_type": fora.pk},
            content_type="application/json",
        )
        self.assertEqual(resposta.status_code, 400)
        self.assertEqual(resposta.json()["content_type"], [OPCAO_INDISPONIVEL])

    # ── Submit ──

    def test_submit_grava_fk_e_m2m(self):
        ct = ContentType.objects.get_for_model(Group)
        resposta = self.client.post(
            "/api/formularios/permissao/submit/",
            {"name": "Pode X", "codename": "pode_x", "content_type": str(ct.pk)},
            content_type="application/json",
        )
        self.assertEqual(resposta.status_code, 201)
        self.assertEqual(Permission.objects.get(codename="pode_x").content_type, ct)

        resposta = self.client.post(
            "/api/formularios/usuario/submit/",
            {"username": "ana", "groups": [str(self.grupos[0].pk), str(self.grupos[1].pk)]},
            content_type="application/json",
        )
        self.assertEqual(resposta.status_code, 201)
        self.assertEqual(get_user_model().objects.get(username="ana").groups.count(), 2)


@override_settings(FORMULARIO_PCI_MODELS_PERMITIDOS=["auth.User"])
class PermissaoFormularioTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x")
        cls.formulario = Formulario.objects.create(
            slug="restrito", nome="Restrito", auto_model="auth.User",
            campos_auto=["username"], permissao="auth.add_user",
        )

    def setUp(self):
        self.client.force_login(self.usuario)

    def _enviar(self):
        return self.client.post("/api/formularios/restrito/submit/", {"username": "novo"}, content_type="application/json")

    def test_sem_permissao_403(self):
        self.assertEqual(self._enviar().status_code, 403)
        self.assertEqual(self.client.get("/api/formularios/restrito/opcoes/username/").status_code, 403)

    def test_com_permissao_envia(self):
        self.usuario.user_permissions.add(Permission.objects.get(content_type__app_label="auth", codename="add_user"))
        resposta = self._enviar()
        self.assertEqual(resposta.status_code, 201, resposta.content)

    def test_formulario_publico_nao_pode_ter_permissao(self):
        formulario = Formulario(slug="x", nome="X", auto_model="auth.User", campos_auto=["username"],
                                publica=True, permissao="auth.add_user")
        with self.assertRaises(ValidationError):
            formulario.full_clean()

    def test_permissao_inexistente(self):
        formulario = Formulario(slug="y", nome="Y", auto_model="auth.User", campos_auto=["username"], permissao="auth.voar")
        with self.assertRaises(ValidationError):
            formulario.full_clean()

    def test_registro_sem_permissao_403(self):
        Formulario.objects.filter(pk=self.formulario.pk).update(permite_edicao=True)
        resposta = self.client.get(f"/api/formularios/restrito/registro/{self.usuario.pk}/")
        self.assertEqual(resposta.status_code, 403)

    def test_superusuario_passa_sem_permissao(self):
        get_user_model().objects.create_superuser("admin", "admin@exemplo.com", "x")
        self.client.login(username="admin", password="x")
        self.assertEqual(self._enviar().status_code, 201)

    def test_anonimo_recebe_401(self):
        self.client.logout()
        self.assertEqual(self._enviar().status_code, 401)
        self.assertEqual(self.client.get("/api/formularios/restrito/opcoes/username/").status_code, 401)

    def test_registro_com_permissao_200(self):
        Formulario.objects.filter(pk=self.formulario.pk).update(permite_edicao=True)
        self.usuario.user_permissions.add(Permission.objects.get(content_type__app_label="auth", codename="add_user"))
        resposta = self.client.get(f"/api/formularios/restrito/registro/{self.usuario.pk}/")
        self.assertEqual(resposta.status_code, 200, resposta.content)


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
    with mock.patch.dict(sys.modules, falsos), mock.patch("formulario_pci.permissoes._pci_auth_ativo", return_value=True):
        yield


@override_settings(FORMULARIO_PCI_MODELS_PERMITIDOS=["auth.User"])
class PciAuthFormularioTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.usuario = get_user_model().objects.create_user("ana", "ana@exemplo.com", "x")
        cls.formulario = Formulario.objects.create(
            slug="restrito", nome="Restrito", auto_model="auth.User",
            campos_auto=["username"], permissao="produto.criar",
        )

    def setUp(self):
        self.client.force_login(self.usuario)

    def _enviar(self):
        return self.client.post("/api/formularios/restrito/submit/", {"username": "novo"}, content_type="application/json")

    def test_validacao_catalogo_vazio(self):
        from formulario_pci.permissoes import validar_codename

        with pci_auth_falso():
            validar_codename("produto.ver")
            for invalido in ("produto", "Produto.Ver"):
                with self.assertRaises(ValidationError, msg=invalido):
                    validar_codename(invalido)

    def test_validacao_catalogo_cheio(self):
        from formulario_pci.permissoes import validar_codename

        with pci_auth_falso(catalogo=["produto.ver"]):
            validar_codename("produto.ver")
            with self.assertRaises(ValidationError):
                validar_codename("produto.criar")

    def test_envio_403_e_201_seguindo_o_pode(self):
        with pci_auth_falso():
            self.assertEqual(self._enviar().status_code, 403)
        with pci_auth_falso(permitidos=["produto.criar"]):
            self.assertEqual(self._enviar().status_code, 201)

    def test_modo_django_nao_usa_o_pode_do_pci_auth(self):
        self.assertEqual(self._enviar().status_code, 403)
