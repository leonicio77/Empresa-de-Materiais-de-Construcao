"""
exibicao_pci.registry
======================
Pontos de extensão da consulta de uma exibição.

A leitura do schema nunca passa por aqui — é sempre auto_schema.py +
overrides do Admin (ExibicaoColuna). O registry cobre só *quais registros*
aparecem.

Uso (em app/services/exibicoes.py de cada projeto):
    from exibicao_pci.registry import register_queryset_filter

    @register_queryset_filter("lista-produtos")
    def produtos_da_empresa(queryset, request):
        return queryset.filter(empresa=request.user.empresa)
"""

import logging

logger = logging.getLogger(__name__)

_filtros: dict = {}
_fontes: dict = {}


def register_queryset_filter(slug: str):
    """
    Restringe os registros de uma exibição — por exemplo, só os da empresa
    do usuário. A função recebe (queryset, request) e devolve o queryset
    filtrado. Vale na listagem, nos totais e na exportação; é aplicada
    depois dos filtros fixos e antes da busca e dos filtros do usuário.
    """
    def decorator(fn):
        if slug in _filtros:
            logger.warning("exibicao_pci.registry: filtro de '%s' já registrado — será substituído.", slug)
        _filtros[slug] = fn
        return fn
    return decorator


def filtro_de_queryset(slug: str):
    """Filtro registrado para a exibição, ou None."""
    return _filtros.get(slug)


def register_exibicao_source(slug: str):
    """
    Substitui a consulta base de uma exibição (`Model.objects.all()` +
    Exibicao.filtros). A função recebe (request, exibicao) e devolve um
    queryset do auto_model — por exemplo, com `select_related` próprio ou
    um manager específico. O @register_queryset_filter continua valendo
    depois dela, assim como busca, filtros, ordenação e paginação.

    Exemplo:
        @register_exibicao_source("pedidos-abertos")
        def pedidos_abertos(request, exibicao):
            return Pedido.objects.abertos()
    """
    def decorator(fn):
        if slug in _fontes:
            logger.warning("exibicao_pci.registry: fonte de '%s' já registrada — será substituída.", slug)
        _fontes[slug] = fn
        return fn
    return decorator


def fonte_de_exibicao(slug: str):
    """Fonte registrada para a exibição, ou None."""
    return _fontes.get(slug)
