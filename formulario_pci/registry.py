"""
formulario_pci.registry
========================
Registro central de handlers de submit custom (e, na edição, de filtros e handlers de edição).

Leitura do schema nunca passa por aqui — é sempre auto_schema.py +
overrides do Admin (FormularioCampo). O registry só cobre o *submit*,
para quando o default (ModelSerializer.save() direto no auto_model) não
for suficiente.

Uso (em app/services/formulario_handlers.py de cada projeto):
    from formulario_pci.registry import register_form_handler

    @register_form_handler("cadastro_produto_com_auditoria")
    def handle_cadastro_produto(dados, request):
        produto = Produto.objects.create(**dados, criado_por=request.user)
        return {"id": produto.pk}
"""

import logging

logger = logging.getLogger(__name__)

_handlers: dict = {}
_filtros_opcoes: dict = {}


def register_form_handler(name: str):
    """
    Decorador para registrar um handler de submit.

    O handler recebe (dados_validados: dict, request) e é responsável por
    persistir os dados. Deve retornar um dict serializável, ou lançar
    ValueError (payload inválido) / PermissionError (sem permissão) para
    erros esperados — a view converte essas exceções em 400/403.

    Exemplo:
        @register_form_handler("cadastro_produto_com_auditoria")
        def handle_cadastro_produto(dados, request):
            ...
    """
    def decorator(fn):
        if name in _handlers:
            logger.warning(
                "formulario_pci.registry: handler '%s' já registrado — será substituído.", name
            )
        _handlers[name] = fn
        logger.debug("formulario_pci.registry: handler '%s' registrado (%s).", name, fn.__qualname__)
        return fn
    return decorator


def executar_submit(name: str, dados: dict, request) -> dict:
    """
    Executa o handler de submit registrado para `name`.
    Lança ValueError se o handler não estiver registrado.
    """
    handler = _handlers.get(name)
    if not handler:
        disponiveis = ", ".join(_handlers.keys()) or "(nenhum)"
        raise ValueError(
            f"Handler de submit '{name}' não registrado. "
            f"Handlers disponíveis: {disponiveis}"
        )
    return handler(dados, request)


def listar_handlers() -> list[str]:
    """Retorna os nomes de todos os handlers de submit registrados."""
    return list(_handlers.keys())


# ──────────────────────────────────────────────
# FILTROS DE OPÇÕES (campos FK / M2M)
# ──────────────────────────────────────────────

def register_options_filter(slug: str, campo: str):
    """
    Decorador para restringir as opções de um campo relacional de um
    formulário — por exemplo, só os registros da empresa do usuário.

    A função recebe (queryset, request) e devolve o queryset filtrado. Vale
    na lista de opções (GET .../opcoes/<campo>/) E no submit: um id fora do
    filtro é recusado com 400.

    Exemplo:
        @register_options_filter("cadastro-produto", "fornecedor")
        def fornecedores_do_usuario(queryset, request):
            return queryset.filter(empresa=request.user.empresa)
    """
    def decorator(fn):
        if (slug, campo) in _filtros_opcoes:
            logger.warning(
                "formulario_pci.registry: filtro de opções '%s.%s' já registrado — será substituído.", slug, campo
            )
        _filtros_opcoes[(slug, campo)] = fn
        return fn
    return decorator


def filtro_de_opcoes(slug: str, campo: str):
    """Filtro registrado para o campo do formulário, ou None."""
    return _filtros_opcoes.get((slug, campo))


# ──────────────────────────────────────────────
# EDIÇÃO (Formulario.permite_edicao)
# ──────────────────────────────────────────────

_filtros_edicao: dict = {}
_handlers_edicao: dict = {}


def register_edit_filter(slug: str):
    """
    Restringe quais registros do auto_model podem ser editados pelo
    formulário — vale na leitura (GET) e no salvamento (PUT); fora do
    filtro = 404. Sem filtro, todos os registros são editáveis por quem
    está logado.

    Exemplo:
        @register_edit_filter("cadastro-pedido")
        def pedidos_do_usuario(queryset, request):
            return queryset.filter(criado_por=request.user)
    """
    def decorator(fn):
        if slug in _filtros_edicao:
            logger.warning("formulario_pci.registry: filtro de edição '%s' já registrado — será substituído.", slug)
        _filtros_edicao[slug] = fn
        return fn
    return decorator


def filtro_de_edicao(slug: str):
    """Filtro de edição registrado para o formulário, ou None."""
    return _filtros_edicao.get(slug)


def register_edit_handler(name: str):
    """
    Edição de um formulário com handler custom (mesmo nome do handler de
    submit). Recebe (instancia, dados_validados, removidos, request):
    `dados_validados` = {...mestre, "<relacao>": [linhas; existentes com "id"]},
    `removidos` = {"<relacao>": [ids]}. Mesmo contrato de exceções do submit.
    """
    def decorator(fn):
        if name in _handlers_edicao:
            logger.warning("formulario_pci.registry: handler de edição '%s' já registrado — será substituído.", name)
        _handlers_edicao[name] = fn
        return fn
    return decorator


def tem_handler_de_edicao(name: str) -> bool:
    return name in _handlers_edicao


def executar_edicao(name: str, instancia, dados: dict, removidos: dict, request) -> dict:
    """Executa o handler de edição; ValueError se não estiver registrado."""
    handler = _handlers_edicao.get(name)
    if not handler:
        raise ValueError(f"Handler de edição '{name}' não registrado.")
    return handler(instancia, dados, removidos, request)


_ajustes_iniciais: dict = {}


def register_edit_initial(slug: str):
    """
    Ajusta os dados que o GET da edição devolve ao front (valores sugeridos,
    ex.: quantidade atendida = mínimo entre o pedido e o estoque). Recebe
    (dados, instancia, request) — dados no formato do envio: {...mestre,
    "<relacao>": [{"id", ...}]} — e devolve os dados ajustados. Não grava
    nada: o PUT valida como sempre. Se a função falhar, o GET responde os
    dados sem ajuste (o erro vai para o log).

    Exemplo:
        @register_edit_initial("atender-pedido")
        def sugerir_quantidades(dados, instancia, request):
            for linha in dados["itens"]:
                linha["quantidade_atendida"] = linha["quantidade_atendida"] or 0
            return dados
    """
    def decorator(fn):
        if slug in _ajustes_iniciais:
            logger.warning("formulario_pci.registry: ajuste inicial '%s' já registrado — será substituído.", slug)
        _ajustes_iniciais[slug] = fn
        return fn
    return decorator


def ajuste_inicial_de_edicao(slug: str):
    """Ajuste dos dados iniciais da edição registrado para o formulário, ou None."""
    return _ajustes_iniciais.get(slug)
