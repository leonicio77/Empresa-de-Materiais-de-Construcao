"""
exibicao_pci.views
===================
A exibição só é renderizada pelo paginas_pci (bloco "exibicao"), que
embute o schema no JSON da página via exibicao_pci.schema. Aqui ficam os
dados:

    api_exibicao_dados    — GET /api/exibicoes/<slug>/dados/
    api_exibicao_exportar — GET /api/exibicoes/<slug>/exportar/  (CSV)
"""

import logging

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from exibicao_pci import consulta
from exibicao_pci.models import Exibicao
from exibicao_pci.permissoes import pode
from exibicao_pci.schema import ErroColuna

logger = logging.getLogger(__name__)


def _checar_acesso(exibicao: Exibicao, request) -> Response | None:
    """401 se não for pública e não houver login; 403 sem a permissão exigida; senão None."""
    if not exibicao.publica and not request.user.is_authenticated:
        return Response({"erro": "Autenticação necessária."}, status=status.HTTP_401_UNAUTHORIZED)
    if exibicao.permissao and not pode(request.user, exibicao.permissao):
        return Response({"erro": "Sem permissão para esta exibição."}, status=status.HTTP_403_FORBIDDEN)
    return None


def _com_erros_tratados(slug: str, fazer):
    """ErroConsulta → 400 (mensagem ao usuário); PermissionError → 403; configuração e o resto → 500 sem detalhes."""
    try:
        return fazer()
    except consulta.ErroConsulta as e:
        return Response({"erro": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except PermissionError:
        logger.warning("exibicao_pci: exibição '%s' aponta para um model fora da whitelist.", slug)
        return Response({"erro": "Exibição indisponível."}, status=status.HTTP_403_FORBIDDEN)
    except (ValueError, ErroColuna):
        logger.exception("exibicao_pci: configuração inválida na exibição '%s'.", slug)
        return Response({"erro": "Exibição com configuração inválida."}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    except Exception:
        logger.exception("exibicao_pci: erro ao consultar a exibição '%s'.", slug)
        return Response({"erro": "Erro interno ao carregar os dados."}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["GET"])
@permission_classes([AllowAny])
def api_exibicao_dados(request, slug):
    """
    GET /api/exibicoes/<slug>/dados/?pagina=2&busca=abc&ordenar=-nome&f.preco__gte=10

    Uma página de linhas: {"linhas", "total", "pagina", "total_paginas",
    "ordenar", "totais"}. Busca, filtros e ordenação só nas colunas que o
    schema permite (ver consulta.py).

    ?tudo=1: a cópia para usar sem internet (consulta.consultar_para_offline),
    que o paginas_pci baixa ao preparar o aparelho.
    """
    exibicao = get_object_or_404(Exibicao, slug=slug, ativo=True)
    acesso_negado = _checar_acesso(exibicao, request)
    if acesso_negado is not None:
        return acesso_negado

    def fazer():
        if request.GET.get("tudo") == "1":
            response = Response(consulta.consultar_para_offline(exibicao, request))
        else:
            response = Response(consulta.consultar(exibicao, request))
        # O front guarda no aparelho (offline-first); nenhum cache HTTP no meio.
        response["Cache-Control"] = "no-store"
        return response

    return _com_erros_tratados(slug, fazer)


@api_view(["GET"])
@permission_classes([AllowAny])
def api_exibicao_exportar(request, slug):
    """
    GET /api/exibicoes/<slug>/exportar/?busca=…&f.…&ordenar=…&colunas=a,b

    CSV com os mesmos filtros da tela, sem paginação. Só com
    Exibicao.permite_exportar.
    """
    exibicao = get_object_or_404(Exibicao, slug=slug, ativo=True)
    acesso_negado = _checar_acesso(exibicao, request)
    if acesso_negado is not None:
        return acesso_negado
    if not exibicao.permite_exportar:
        return Response({"erro": "Esta exibição não permite exportar."}, status=status.HTTP_403_FORBIDDEN)

    def fazer():
        response = HttpResponse(consulta.exportar_csv(exibicao, request), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="{exibicao.slug}.csv"'
        response["Cache-Control"] = "no-store"
        return response

    return _com_erros_tratados(slug, fazer)
