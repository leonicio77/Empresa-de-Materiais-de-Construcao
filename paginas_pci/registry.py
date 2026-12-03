"""
paginas_pci.registry
====================
Registro central de data sources e decorador de permissão para auto-query.

Cada app do PCI registra seus próprios data sources aqui.
O componente de páginas chama `obter_dados(name, request, config)` sem precisar
saber de qual app os dados vêm.

Uso (em app/datasources.py de cada projeto):
    from paginas_pci.registry import register_datasource

    @register_datasource("estoque_produtos")
    def ds_estoque(request, config):
        qs = Produto.objects.filter(ativo=True)
        campos = config.get("campos", ["nome", "quantidade"])
        return {
            "dados": list(qs.values(*campos)),
            "total": qs.count(),
        }

Para permitir auto-query em um model (sem escrever datasource):
    from paginas_pci.registry import allow_auto_query

    @allow_auto_query
    class Produto(models.Model):
        ...
"""

import logging

logger = logging.getLogger(__name__)

_datasources: dict = {}


def register_datasource(name: str):
    """
    Decorador para registrar um data source.

    O data source é uma função que recebe (request, config) e retorna
    um dict com os dados a serem renderizados pelo bloco.

    Exemplo:
        @register_datasource("estoque_produtos")
        def ds_estoque(request, config):
            return {"dados": [...], "total": 42}
    """
    def decorator(fn):
        if name in _datasources:
            logger.warning(
                "paginas_pci.registry: datasource '%s' já registrado — será substituído.", name
            )
        _datasources[name] = fn
        logger.debug("paginas_pci.registry: datasource '%s' registrado (%s).", name, fn.__qualname__)
        return fn
    return decorator


def obter_dados(name: str, request, config: dict) -> dict:
    """
    Executa o data source registrado para `name`.
    Lança ValueError se o datasource não estiver registrado.
    """
    ds = _datasources.get(name)
    if not ds:
        disponiveis = ", ".join(_datasources.keys()) or "(nenhum)"
        raise ValueError(
            f"Datasource '{name}' não registrado. "
            f"Datasources disponíveis: {disponiveis}"
        )
    return ds(request, config)


def listar_datasources() -> list[str]:
    """Retorna os nomes de todos os data sources registrados."""
    return list(_datasources.keys())


def allow_auto_query(model_class):
    """
    Decorador de classe para permitir que um model seja consultado
    automaticamente pelo auto-datasource (sem registrar datasource explícito).

    Exemplo:
        @allow_auto_query
        class Produto(models.Model):
            nome = CharField(...)
            quantidade = IntegerField(...)

    Depois, no Admin, configure um BlocoConteudo com:
        configuracao = {"auto_model": "app.Produto", "campos": ["nome", "quantidade"]}
    """
    model_class._paginas_pci_permitido = True
    logger.debug(
        "paginas_pci.registry: model '%s.%s' permitido para auto-query.",
        model_class._meta.app_label, model_class.__name__,
    )
    return model_class
