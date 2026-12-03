"""
formulario_pci.views
=====================
Views do app de formulário dinâmico reutilizável do PCI.

O formulário só é renderizado pelo paginas_pci (bloco "formulario"), que
embute o schema no JSON da página via formulario_pci.schema. Aqui ficam o
envio e as opções dos campos relacionais:

    api_formulario_submit  — POST /api/formularios/<slug>/submit/
    api_formulario_opcoes  — GET  /api/formularios/<slug>/opcoes/<campo>/
    api_formulario_registro — GET/PUT /api/formularios/<slug>/registro/<pk>/
"""

import json
import logging
import uuid

from django.core.exceptions import FieldDoesNotExist, ValidationError
from django.db import IntegrityError, models, transaction
from django.db.models import Q
from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from formulario_pci import auto_schema, gravacao, regras, registry
from formulario_pci.gravacao import queryset_de_opcoes
from formulario_pci.schema import campos_efetivos, inlines_efetivos
from formulario_pci.models import EnvioProcessado, Formulario
from formulario_pci.permissoes import pode

logger = logging.getLogger(__name__)


# ──────────────────────────────────────────────
# HELPERS
# ──────────────────────────────────────────────

SO_EDICAO = "Este formulário só edita registros existentes: abra-o a partir do registro."


def _checar_acesso(formulario: Formulario, request) -> Response | None:
    """401 se não for público e não houver login; 403 sem a permissão exigida; senão None."""
    if not formulario.publica and not request.user.is_authenticated:
        return Response(
            {"erro": "Autenticação necessária."},
            status=status.HTTP_401_UNAUTHORIZED,
        )
    if formulario.permissao and not pode(request.user, formulario.permissao):
        return Response(
            {"erro": "Sem permissão para este formulário."},
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


def _chave_idempotencia(request) -> uuid.UUID | None:
    """UUID do header Idempotency-Key, ou None sem header. ValueError se não for UUID."""
    bruto = request.headers.get("Idempotency-Key")
    return None if bruto is None else uuid.UUID(bruto)


def _usuario_id(request):
    return request.user.pk if request.user.is_authenticated else None


def _resposta_registrada(registro: EnvioProcessado, formulario: Formulario, request) -> Response:
    """Chave já vista: repete a resposta original, ou 409 se não for o mesmo envio."""
    if registro.formulario_id != formulario.pk or registro.usuario_id != _usuario_id(request):
        return Response({"erro": "Chave já usada em outro envio."}, status=status.HTTP_409_CONFLICT)
    if registro.status is None:
        return Response({"erro": "Envio em processamento."}, status=status.HTTP_409_CONFLICT)
    response = Response(registro.resposta, status=registro.status)
    response["Idempotent-Replay"] = "true"
    return response


def _gravar(formulario: Formulario, request, chave: uuid.UUID | None, executar, status_sucesso=status.HTTP_201_CREATED) -> Response:
    """
    `executar()` (grava e devolve o corpo da resposta) e o registro de
    idempotência na mesma transação: os dois entram juntos ou nenhum entra —
    o handler não precisa ser idempotente.
    """
    with transaction.atomic():
        registro = None
        if chave is not None:
            try:
                with transaction.atomic():
                    registro = EnvioProcessado.objects.create(
                        chave=chave, formulario=formulario, usuario_id=_usuario_id(request),
                    )
            except IntegrityError:
                # Outra requisição com a mesma chave terminou primeiro (no
                # PostgreSQL este INSERT esperou o commit dela).
                return _resposta_registrada(EnvioProcessado.objects.get(chave=chave), formulario, request)

        resultado = executar()

        if registro is not None:
            registro.status = status_sucesso
            registro.resposta = resultado
            registro.save(update_fields=["status", "resposta"])

    return Response(resultado, status=status_sucesso)


CHAVE_DADOS_MULTIPART = "_dados"


def _dados_do_pedido(request):
    """
    JSON (o normal) ou multipart (formulário com campo `arquivo`): os valores
    vêm em JSON na parte `_dados` e cada arquivo na parte com o nome do campo.
    """
    if not request.content_type.startswith("multipart/"):
        return request.data
    try:
        dados = json.loads(request.data.get(CHAVE_DADOS_MULTIPART) or "{}")
    except ValueError:
        return None
    if not isinstance(dados, dict):
        return None
    for nome, arquivo in request.FILES.items():
        dados[nome] = arquivo
    return dados


def _processar_envio(request, formulario: Formulario, instancia=None) -> Response:
    """Idempotência + validação (mestre e linhas) + gravação. `instancia` = edição."""
    try:
        chave = _chave_idempotencia(request)
    except ValueError:
        return Response({"erro": "Idempotency-Key inválida."}, status=status.HTTP_400_BAD_REQUEST)

    # Antes da validação: o reenvio de um cadastro que já entrou falharia com "já existe".
    if chave is not None:
        registro = EnvioProcessado.objects.filter(chave=chave).first()
        if registro is not None:
            return _resposta_registrada(registro, formulario, request)

    try:
        envio = gravacao.validar(formulario, request, _dados_do_pedido(request), instancia)
    except gravacao.ErrosDeValidacao as e:
        return Response(e.erros, status=status.HTTP_400_BAD_REQUEST)

    if instancia is None:
        if formulario.handler:
            return _gravar(formulario, request, chave, lambda: registry.executar_submit(formulario.handler, envio.dados(), request))
        return _gravar(formulario, request, chave, lambda: {"id": gravacao.gravar(envio).pk})

    if formulario.handler:
        executar = lambda: registry.executar_edicao(formulario.handler, instancia, envio.dados(), envio.removidos(), request)
    else:
        executar = lambda: {"id": gravacao.gravar(envio).pk}
    return _gravar(formulario, request, chave, executar, status.HTTP_200_OK)


def _com_erros_tratados(slug: str, fazer) -> Response:
    """PermissionError → 403, ValueError → 400, o resto → 500 sem detalhes (no log)."""
    try:
        return fazer()
    except Http404:
        raise
    except PermissionError as e:
        return Response({"erro": str(e)}, status=status.HTTP_403_FORBIDDEN)
    except ValueError as e:
        return Response({"erro": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception:
        logger.exception("formulario_pci: erro ao processar envio do formulário '%s'.", slug)
        return Response(
            {"erro": "Erro interno ao processar o envio."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


# ──────────────────────────────────────────────
# API — Submit
# ──────────────────────────────────────────────

@api_view(["POST"])
@permission_classes([AllowAny])
def api_formulario_submit(request, slug):
    """
    POST /api/formularios/<slug>/submit/

    Valida mestre e linhas dos inlines ({...mestre, "<relacao>": [{...}]})
    via ModelSerializers dinâmicos restritos ao schema efetivo. Sem
    handler: salva no auto_model e nos models filhos, numa transação. Com
    handler: delega para formulario_pci.registry.executar_submit, que
    recebe {...mestre, "<relacao>": [linhas validadas]}.

    Header opcional `Idempotency-Key` (UUID): a mesma chave nunca grava
    duas vezes — o reenvio devolve a resposta original com
    `Idempotent-Replay: true` (fila offline do paginas_pci).
    """
    formulario = get_object_or_404(Formulario, slug=slug, ativo=True)

    acesso_negado = _checar_acesso(formulario, request)
    if acesso_negado is not None:
        return acesso_negado
    if not formulario.permite_criacao:
        # 405 com "erro": a fila offline do paginas_pci trata como erro definitivo (não reenvia).
        return Response({"erro": SO_EDICAO}, status=status.HTTP_405_METHOD_NOT_ALLOWED)

    return _com_erros_tratados(slug, lambda: _processar_envio(request, formulario))


# ──────────────────────────────────────────────
# API — Registro (edição)
# ──────────────────────────────────────────────

@api_view(["GET", "PUT"])
@permission_classes([AllowAny])
def api_formulario_registro(request, slug, pk):
    """
    GET /api/formularios/<slug>/registro/<pk>/ — dados do registro para editar
    PUT /api/formularios/<slug>/registro/<pk>/ — salva a edição

    Só com Formulario.permite_edicao e usuário logado (mesmo em formulário
    público). Registros fora do @register_edit_filter = 404. O PUT recebe
    {...mestre, "<relacao>": [{"id"?, ...}], "_removidos": {"<relacao>": [ids]}}:
    linha com id atualiza, sem id cria, e só os ids de `_removidos` são
    apagados (linha ausente fica). Idempotency-Key como no submit.
    """
    formulario = get_object_or_404(Formulario, slug=slug, ativo=True)
    if not request.user.is_authenticated:
        return Response({"erro": "Autenticação necessária."}, status=status.HTTP_401_UNAUTHORIZED)
    acesso_negado = _checar_acesso(formulario, request)
    if acesso_negado is not None:
        return acesso_negado
    if not formulario.permite_edicao:
        return Response({"erro": "Este formulário não permite edição."}, status=status.HTTP_403_FORBIDDEN)

    def fazer():
        instancia = gravacao.registro_para_edicao(formulario, pk, request)
        if request.method == "GET":
            response = Response(gravacao.dados_do_registro(formulario, instancia, request))
            response["Cache-Control"] = "no-store"
            return response
        return _processar_envio(request, formulario, instancia)

    return _com_erros_tratados(slug, fazer)


# ──────────────────────────────────────────────
# API — Opções de campos relacionais (FK / M2M)
# ──────────────────────────────────────────────

LIMITE_OPCOES_PADRAO = 50
LIMITE_OPCOES_MAX = 200


def _campo_relacional(formulario: Formulario, nome: str):
    """
    (Field Django, campo efetivo do schema) de `nome` se for um campo relacional
    do schema efetivo; senão Http404. `nome` qualificado ("itens.produto") =
    campo da linha de um inline.
    """
    try:
        if "." in nome:
            relacao, nome_campo = nome.split(".", 1)
            inline = next((i for i in inlines_efetivos(formulario) if i["name"] == relacao), None)
            if inline is None:
                raise Http404
            Model, efetivos = inline["model"], inline["fields"]
        else:
            Model = auto_schema.resolver_model(formulario.auto_model)
            efetivos, nome_campo = campos_efetivos(formulario), nome
        efetivo = next((c for c in efetivos if c["name"] == nome_campo), None)
        field = Model._meta.get_field(nome_campo)
    except (PermissionError, ValueError, FieldDoesNotExist):
        raise Http404
    if efetivo is None or not efetivo.get("fk") or not auto_schema.eh_relacao_editavel(field):
        raise Http404
    return field, efetivo


def _pks_validos(Model, brutos) -> list:
    """Converte os ids recebidos para o tipo da pk, ignorando os inválidos."""
    pks = []
    for bruto in brutos:
        try:
            pks.append(Model._meta.pk.to_python(bruto))
        except ValidationError:
            continue
    return pks


def _filtrar_busca(queryset, busca: str):
    """icontains nos campos de texto do model; se `busca` for uma pk válida, também por pk."""
    Model = queryset.model
    condicao = Q()
    for f in Model._meta.concrete_fields:
        if isinstance(f, (models.CharField, models.TextField)):
            condicao |= Q(**{f"{f.name}__icontains": busca})
    pk = _pks_validos(Model, [busca])
    if pk:
        condicao |= Q(pk=pk[0])
    return queryset.filter(condicao) if condicao else queryset.none()


def _limite(bruto) -> int:
    try:
        return max(1, min(int(bruto), LIMITE_OPCOES_MAX))
    except (TypeError, ValueError):
        return LIMITE_OPCOES_PADRAO


@api_view(["GET"])
@permission_classes([AllowAny])
def api_formulario_opcoes(request, slug, campo):
    """
    GET /api/formularios/<slug>/opcoes/<campo>/?busca=&ids=1,2&limite=50

    Opções de um campo FK/O2O/M2M do formulário: {"opcoes": [{value, label}],
    "completo"}. `completo` = sem busca/ids e a lista inteira coube no
    limite (o front pode guardá-la offline e filtrar localmente). Só atende
    campos do schema efetivo, com a mesma regra de acesso do submit;
    respeita limit_choices_to e o filtro de @register_options_filter.
    """
    formulario = get_object_or_404(Formulario, slug=slug, ativo=True)
    acesso_negado = _checar_acesso(formulario, request)
    if acesso_negado is not None:
        return acesso_negado

    field, efetivo = _campo_relacional(formulario, campo)
    queryset = queryset_de_opcoes(formulario, field, request, campo)
    busca = request.GET.get("busca", "").strip()
    ids = [i for i in request.GET.get("ids", "").split(",") if i]

    if ids:
        queryset = queryset.filter(pk__in=_pks_validos(queryset.model, ids))
    if busca:
        queryset = _filtrar_busca(queryset, busca)
    if not queryset.ordered:
        queryset = queryset.order_by("pk")

    limite = _limite(request.GET.get("limite"))
    itens = list(queryset[: limite + 1])
    opcoes = [{"value": obj.pk, "label": str(obj)} for obj in itens[:limite]]
    # Só os caminhos que o schema pede (condições com `via`): o cliente não escolhe.
    vias = efetivo["fk"].get("atributos") or []
    if vias and opcoes:
        atributos = regras.resolver_vias(queryset.model, [o["value"] for o in opcoes], vias)
        for opcao in opcoes:
            opcao["atributos"] = atributos.get(str(opcao["value"]), {via: None for via in vias})
    response = Response({
        "opcoes": opcoes,
        "completo": not busca and not ids and len(itens) <= limite,
    })
    response["Cache-Control"] = "no-store"
    return response

