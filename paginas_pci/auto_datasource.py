"""
paginas_pci.auto_datasource
============================
Gera queries automáticas a partir da configuração do bloco,
sem necessidade de registrar um datasource explícito.

Segurança: só consulta models que estejam na whitelist
(settings.PAGINAS_PCI_MODELS_PERMITIDOS ou @allow_auto_query).

Exemplo de configuração no BlocoConteudo:
    tipo = "tabela"
    datasource = ""  (vazio)
    configuracao = {
        "auto_model": "app.Produto",
        "campos": ["nome", "quantidade", "preco"],
        "rotulos": ["Produto", "Qtd", "Preço (R$)"],
        "ordenar_por": "-quantidade",
        "paginacao": 20,
        "busca": true
    }
"""

import logging

from django.apps import apps
from django.conf import settings
from django.db.models import Avg, Count, Max, Min, Sum

logger = logging.getLogger(__name__)


# Mapa de funções de agregação suportadas
_AGREGACOES = {
    "count": Count,
    "sum": Sum,
    "avg": Avg,
    "min": Min,
    "max": Max,
}


def is_model_permitido(app_label: str, model_name: str) -> bool:
    """
    Verifica se o model está na whitelist (settings OU decorator).
    Retorna True se o model pode ser consultado via auto-datasource.
    """
    full_name = f"{app_label}.{model_name}"

    # 1. Verifica settings
    permitidos = getattr(settings, "PAGINAS_PCI_MODELS_PERMITIDOS", [])
    if full_name in permitidos:
        return True

    # 2. Verifica decorator @allow_auto_query
    try:
        Model = apps.get_model(app_label, model_name)
        return getattr(Model, "_paginas_pci_permitido", False)
    except LookupError:
        return False


def _resolver_model(auto_model: str):
    """Resolve 'app_label.ModelName' para a classe do model Django."""
    if not auto_model or "." not in auto_model:
        raise ValueError(
            f"auto_model inválido: '{auto_model}'. "
            "Use o formato 'app_label.ModelName'. Ex: 'app.Produto'."
        )
    app_label, model_name = auto_model.rsplit(".", 1)

    if not is_model_permitido(app_label, model_name):
        raise PermissionError(
            f"Model '{auto_model}' não está na whitelist. "
            "Adicione em PAGINAS_PCI_MODELS_PERMITIDOS ou use @allow_auto_query."
        )

    try:
        return apps.get_model(app_label, model_name)
    except LookupError:
        raise ValueError(f"Model '{auto_model}' não encontrado no Django.")


def auto_query_tabela(request, config: dict) -> dict:
    """
    Gera dados para um bloco do tipo 'tabela' ou 'lista_cards'.

    Config esperada:
        auto_model: str           — "app.Produto"
        campos: list[str]         — ["nome", "quantidade"]
        rotulos: list[str]        — ["Produto", "Qtd"] (opcional)
        ordenar_por: str          — "-quantidade" (opcional)
        paginacao: int            — 20 (opcional, default 50)
        busca: bool               — true (opcional)
        filtros: list[dict]       — [{"campo": "ativo", "valor": true}] (opcional)
        pagina_num: int           — página atual (vem do request, não do config)

    Retorna:
        {
            "dados": [{"nome": "X", "quantidade": 10}, ...],
            "total": 42,
            "pagina": 1,
            "total_paginas": 3,
            "campos": ["nome", "quantidade"],
            "rotulos": ["Produto", "Qtd"],
        }
    """
    Model = _resolver_model(config.get("auto_model", ""))
    campos = config.get("campos", [])
    rotulos = config.get("rotulos", campos)
    ordenar = config.get("ordenar_por", "pk")
    paginacao = config.get("paginacao", 50)
    busca_texto = request.GET.get("busca", "").strip() if config.get("busca") else ""

    qs = Model.objects.all()

    # Aplica filtros estáticos da configuração
    for filtro in config.get("filtros", []):
        campo_filtro = filtro.get("campo")
        valor_filtro = filtro.get("valor")
        if campo_filtro:
            qs = qs.filter(**{campo_filtro: valor_filtro})

    # Aplica busca textual (icontains em todos os campos de texto)
    if busca_texto and campos:
        from django.db.models import Q
        q = Q()
        for campo in campos:
            try:
                field = Model._meta.get_field(campo.split("__")[0])
                if hasattr(field, "max_length"):  # CharField, TextField
                    q |= Q(**{f"{campo}__icontains": busca_texto})
            except Exception:
                pass
        if q:
            qs = qs.filter(q)

    # Ordenação
    qs = qs.order_by(ordenar)

    # Total antes da paginação
    total = qs.count()

    # Paginação
    pagina_num = int(request.GET.get("pagina", 1))
    total_paginas = max(1, (total + paginacao - 1) // paginacao)
    pagina_num = max(1, min(pagina_num, total_paginas))
    offset = (pagina_num - 1) * paginacao
    dados = list(qs.values(*campos)[offset:offset + paginacao]) if campos else []

    return {
        "dados": dados,
        "total": total,
        "pagina": pagina_num,
        "total_paginas": total_paginas,
        "campos": campos,
        "rotulos": rotulos,
    }


def auto_query_kpi(request, config: dict) -> dict:
    """
    Gera dados para um bloco do tipo 'kpi'.

    Config esperada:
        auto_model: str     — "app.Produto"
        agregacao: str      — "count" | "sum" | "avg" | "min" | "max"
        campo: str|null     — campo para agregação (null = count)
        filtros: list[dict] — filtros opcionais

    Retorna:
        {"valor": 42}
    """
    Model = _resolver_model(config.get("auto_model", ""))
    agregacao_nome = config.get("agregacao", "count")
    campo = config.get("campo")

    qs = Model.objects.all()
    for filtro in config.get("filtros", []):
        campo_filtro = filtro.get("campo")
        valor_filtro = filtro.get("valor")
        if campo_filtro:
            qs = qs.filter(**{campo_filtro: valor_filtro})

    if agregacao_nome == "count":
        valor = qs.count()
    else:
        func = _AGREGACOES.get(agregacao_nome)
        if not func:
            raise ValueError(
                f"Agregação '{agregacao_nome}' não suportada. "
                f"Use: {', '.join(_AGREGACOES.keys())}."
            )
        if not campo:
            raise ValueError(
                f"O campo 'campo' é obrigatório para agregação '{agregacao_nome}'."
            )
        resultado = qs.aggregate(resultado=func(campo))
        valor = resultado.get("resultado", 0) or 0

    return {"valor": valor}


def auto_query_grafico(request, config: dict) -> dict:
    """
    Gera dados para um bloco do tipo 'grafico' (Chart.js).

    Config esperada:
        auto_model: str       — "app.Movimentacao"
        tipo_grafico: str     — "bar" | "line" | "pie" | "doughnut"
        eixo_x: str           — campo para o eixo X (agrupamento)
        eixo_y: str           — campo para o eixo Y (valor)
        agregacao: str        — "count" | "sum" | "avg" (default: count)
        cores: list[str]      — cores hex (opcional)
        filtros: list[dict]   — filtros opcionais
        limite: int           — limite de grupos (default: 20)

    Retorna:
        {
            "tipo_grafico": "bar",
            "labels": ["Jan", "Fev", "Mar"],
            "datasets": [{"label": "Total", "data": [10, 20, 15]}],
            "cores": ["#3B82F6", "#10B981", "#F59E0B"]
        }
    """
    Model = _resolver_model(config.get("auto_model", ""))
    eixo_x = config.get("eixo_x")
    eixo_y = config.get("eixo_y")
    agregacao_nome = config.get("agregacao", "count")
    limite = config.get("limite", 20)

    if not eixo_x:
        raise ValueError("O campo 'eixo_x' é obrigatório para gráficos.")

    qs = Model.objects.all()
    for filtro in config.get("filtros", []):
        campo_filtro = filtro.get("campo")
        valor_filtro = filtro.get("valor")
        if campo_filtro:
            qs = qs.filter(**{campo_filtro: valor_filtro})

    # Agrupamento
    if agregacao_nome == "count":
        dados = (
            qs.values(eixo_x)
            .annotate(valor=Count("pk"))
            .order_by(eixo_x)[:limite]
        )
    else:
        func = _AGREGACOES.get(agregacao_nome)
        if not func or not eixo_y:
            raise ValueError(
                f"Agregação '{agregacao_nome}' requer campo 'eixo_y'."
            )
        dados = (
            qs.values(eixo_x)
            .annotate(valor=func(eixo_y))
            .order_by(eixo_x)[:limite]
        )

    labels = [str(d[eixo_x]) for d in dados]
    values = [float(d["valor"] or 0) for d in dados]

    # Cores padrão (azul, verde, amarelo, vermelho, roxo, ciano, rosa, laranja)
    cores_padrao = [
        "#3B82F6", "#10B981", "#F59E0B", "#EF4444",
        "#8B5CF6", "#06B6D4", "#EC4899", "#F97316",
    ]
    cores = config.get("cores", cores_padrao)

    return {
        "tipo_grafico": config.get("tipo_grafico", "bar"),
        "labels": labels,
        "datasets": [{"label": config.get("rotulo_dataset", "Total"), "data": values}],
        "cores": cores,
    }


def executar_auto_query(tipo_bloco: str, request, config: dict) -> dict:
    """
    Dispatcher: chama a função de auto-query adequada ao tipo do bloco.
    """
    handlers = {
        "tabela": auto_query_tabela,
        "lista_cards": auto_query_tabela,  # Mesmo formato, renderização diferente
        "kpi": auto_query_kpi,
        "grafico": auto_query_grafico,
    }
    handler = handlers.get(tipo_bloco)
    if not handler:
        raise ValueError(
            f"Auto-query não suportada para tipo '{tipo_bloco}'. "
            f"Tipos suportados: {', '.join(handlers.keys())}."
        )
    return handler(request, config)
