"""Campo `arquivo` (FileField): tipo inferido, envio multipart, extensão e tamanho."""

import json
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from formulario_pci.models import Formulario, FormularioCampo
from formulario_pci.registry import register_form_handler
from formulario_pci.schema import schema_do_formulario

URL = "/api/formularios/anexo/submit/"
recebidos = []


@register_form_handler("teste_anexo")
def _handler(dados, request):
    arquivo = dados["arquivo"]
    recebidos.append((dados["descricao"], arquivo.name, arquivo.read()))
    return {"ok": True}


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class CampoArquivoTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.formulario = Formulario.objects.create(
            slug="anexo", nome="Anexo", auto_model="testes_pci.Anexo",
            campos_auto=["descricao", "arquivo"], publica=True, handler="teste_anexo",
        )
        FormularioCampo.objects.create(
            formulario=cls.formulario, nome="arquivo", config={"aceitar": ".xml,.json", "max_mb": 1},
        )

    def setUp(self):
        recebidos.clear()

    def enviar(self, arquivo, dados=None):
        corpo = {"_dados": json.dumps(dados or {"descricao": "Nota"})}
        if arquivo is not None:
            corpo["arquivo"] = arquivo
        return self.client.post(URL, corpo)

    def test_filefield_vira_tipo_arquivo_com_a_config(self):
        campos = {c["name"]: c for c in schema_do_formulario(self.formulario)["fields"]}
        self.assertEqual(campos["arquivo"]["type"], "arquivo")
        self.assertEqual(campos["arquivo"]["config"]["aceitar"], ".xml,.json")

    def test_multipart_entrega_o_arquivo_ao_handler(self):
        resposta = self.enviar(SimpleUploadedFile("nota.xml", b"<nfe/>"))
        self.assertEqual(resposta.status_code, 201, resposta.content)
        self.assertEqual(recebidos, [("Nota", "nota.xml", b"<nfe/>")])

    def test_extensao_fora_do_aceitar_e_recusada(self):
        resposta = self.enviar(SimpleUploadedFile("nota.pdf", b"x"))
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("arquivo", resposta.json())
        self.assertEqual(recebidos, [])

    def test_arquivo_maior_que_o_limite_e_recusado(self):
        resposta = self.enviar(SimpleUploadedFile("grande.json", b"x" * (1024 * 1024 + 1)))
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("1 MB", resposta.json()["arquivo"][0])

    def test_sem_arquivo_e_obrigatorio(self):
        resposta = self.enviar(None)
        self.assertEqual(resposta.status_code, 400)
        self.assertIn("arquivo", resposta.json())

    def test_multipart_sem_dados_json_valido_e_recusado(self):
        resposta = self.client.post(URL, {"_dados": "{quebrado", "arquivo": SimpleUploadedFile("a.xml", b"x")})
        self.assertEqual(resposta.status_code, 400)

    def test_json_continua_funcionando_sem_arquivo(self):
        Formulario.objects.create(slug="so-texto", nome="T", auto_model="testes_pci.Produto",
                                  campos_auto=["nome"], publica=True)
        resposta = self.client.post("/api/formularios/so-texto/submit/", {"nome": "X"}, content_type="application/json")
        self.assertEqual(resposta.status_code, 201)
