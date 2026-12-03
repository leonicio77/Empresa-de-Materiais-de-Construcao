# paginas_pci — casca das aplicações PCI

O `paginas_pci` monta as telas dos apps do PCI **pelo Django Admin, sem
escrever HTML**. Você cadastra uma página, divide em seções e coloca blocos
(texto, tabela, gráfico, formulário…). O componente desenha tudo no celular
com a "casca" do PCI: barra de topo, barra inferior com atalhos, botão
"Registrar" e menu "Mais". As páginas também abrem **sem internet**, e os
formulários enviados offline ficam numa fila até a conexão voltar.

```
Aplicação ─┬─ Página ── Seção ── Bloco ── Ação (botão)
           └─ Menu ── Item de menu
```

- **Aplicação**: o app (ex.: "Gestão de Produtos"). Define nome, ícone e cor.
- **Página**: uma tela, com endereço `/<aplicacao>/<pagina>/`.
- **Seção**: uma faixa da página, com 1 a 4 colunas.
- **Bloco**: o conteúdo de uma coluna (os tipos estão na tabela abaixo).
- **Ação**: botão de um bloco (ir para outra página, abrir um link ou chamar o servidor).
- **Menu**: o que aparece na barra inferior, no "Mais" e no botão "Registrar".

## Tutorial: sua primeira página

### 1. Instalar no serviço (uma vez só)

Copie as pastas `paginas_pci/` (e, se for usar, `formulario_pci/` e
`exibicao_pci/`) para a raiz do serviço. Depois:

```python
# config/settings.py
INSTALLED_APPS = [
    ...,
    "nested_admin",        # pip install django-nested-admin==4.0.2
    "paginas_pci",
    "formulario_pci",      # opcional: bloco "formulario"
    "exibicao_pci",        # opcional: bloco "exibicao"
]

MIDDLEWARE = [
    ...,
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "paginas_pci.dono.DonoDoCacheMiddleware",   # logo depois do de autenticação
    ...,
]

# config/urls.py — paginas_pci por último: a rota /<app>/<pagina>/ pega quase tudo
urlpatterns = [
    ...,
    path("", include("formulario_pci.urls")),
    path("", include("exibicao_pci.urls")),
    path("", include("paginas_pci.urls")),
]
```

```bash
python manage.py migrate
```

O build do React já vem pronto em `static/paginas_pci/dist`. Não precisa de Node.

### 2. Criar a aplicação

No admin, em **Módulo de Páginas PCI → Aplicações → Adicionar**:

| Campo | Exemplo |
| --- | --- |
| Slug | `produtos` |
| Nome | Gestão de Produtos |
| Ícone | `bi-box-seam` (nomes do [Bootstrap Icons](https://icons.getbootstrap.com/)) |
| Cor primária | `#2E7D32` |

### 3. Criar a página

Em **Páginas → Adicionar**, escolha a aplicação e preencha:

| Campo | Exemplo | Para que serve |
| --- | --- | --- |
| Slug | `inicio` | A página fica em `/produtos/inicio/` |
| Título | Início | Aparece no topo |
| Modo | Normal | **Normal** para telas de navegar; **Foco** para registrar ou editar (seta de voltar, botão de enviar fixo embaixo) |
| Permissão | *(vazio)* | Vazio = qualquer pessoa logada. Ex.: `app.view_produto` (ou `produto.ver` com `pci_auth`) |
| Pública | desmarcado | Marcado = abre sem login |
| Disponível sem internet | marcado | O aparelho guarda a página para abrir offline |

Na mesma tela, adicione as **seções** e, dentro de cada uma, os **blocos**.
Por exemplo, uma seção "1 coluna" com um bloco **Card informativo**:

```json
{"conteudo": "Bem-vindo! Use o botão <b>Registrar</b> para lançar uma movimentação.", "icone": "bi-info-circle", "cor": "verde"}
```

Salve e abra `/produtos/inicio/`. A página já aparece com a casca.

### 4. Pôr dados na página

Há dois jeitos:

**a) Exibição de dados (recomendado para listas).** Crie uma exibição no
`exibicao_pci` (veja o [tutorial dele](../exibicao_pci/README.md)) e
adicione um bloco **Exibição de dados**:

```json
{"exibicao_slug": "lista-produtos"}
```

**b) Blocos simples com consulta automática** (tabela, lista de cards, KPI,
gráfico). Libere o model uma vez:

```python
from paginas_pci.registry import allow_auto_query

@allow_auto_query
class Produto(models.Model): ...
```

e configure o bloco **Tabela de dados**:

```json
{"auto_model": "estoque.Produto", "campos": ["nome", "quantidade"], "rotulos": ["Produto", "Qtd"],
 "ordenar_por": "-quantidade", "paginacao": 20, "busca": true}
```

Para números calculados (um KPI de total, um gráfico por mês), escreva um
*datasource* no serviço e ponha o nome dele no campo **Data Source** do bloco:

```python
# app/datasources.py (importe em AppConfig.ready)
from paginas_pci.registry import register_datasource

@register_datasource("total_em_estoque")
def total_em_estoque(request, config):
    return {"valor": Produto.objects.aggregate(t=Sum("quantidade"))["t"]}
```

### 5. Pôr um formulário

Crie o formulário no `formulario_pci` (veja o [tutorial dele](../formulario_pci/README.md)),
crie uma página em **modo Foco** (ex.: `novo-produto`) e adicione um bloco
**Formulário de entrada**:

```json
{"formulario_slug": "cadastro-produto", "botao_texto": "Salvar"}
```

O envio passa pela fila offline: sem internet, ele fica guardado e sai
sozinho quando a conexão voltar.

### 6. Montar o menu

Em **Menus → Adicionar**, crie um menu com **Local = Principal** e adicione
itens apontando para as páginas. Marque **Atalho no celular** em até 4 itens:
eles vão para a barra inferior, e o resto fica no "Mais". Para o botão do meio
("Registrar"), crie outro menu com **Local = Registrar**, com os itens das
páginas de formulário.

Pronto: o app tem início, lista, cadastro e menu, e funciona sem internet.

## Tipos de bloco

| Tipo | O que mostra | `configuracao` (exemplo) |
| --- | --- | --- |
| `texto` | Texto com HTML simples | `{"conteudo": "<p>Olá</p>"}` |
| `imagem` | Uma imagem | `{"src": "/static/x.png", "alt": "…", "legenda": "…"}` |
| `card` | Caixa colorida com ícone | `{"conteudo": "…", "icone": "bi-star", "cor": "azul"}` |
| `alerta` | Faixa de aviso | `{"conteudo": "…", "tipo_alerta": "warning"}` (`info`, `success`, `warning`, `danger`) |
| `separador` | Linha divisória | `{}` |
| `html_raw` | HTML livre, sem limpeza (use com cuidado) | `{"conteudo": "…"}` |
| `tabela` | Tabela com busca e paginação | `auto_model` + `campos` (ver passo 4) ou datasource |
| `lista_cards` | Lista em cartões | igual à tabela |
| `kpi` | Um número grande | datasource devolvendo `{"valor": 42}`; config `{"icone", "cor", "sufixo"}` |
| `grafico` | Gráfico (Chart.js) | datasource devolvendo `{"labels": [...], "datasets": [{"label", "data"}]}`; config `{"tipo_grafico": "bar", "altura": 300}` |
| `registro` | Detalhe de um item (rótulo: valor) | datasource devolvendo `{"titulo", "campos": [{"rotulo", "valor"}]}` |
| `formulario` | Formulário do `formulario_pci` | `{"formulario_slug": "…", "botao_texto": "Salvar"}` |
| `exibicao` | Tabela do `exibicao_pci` | `{"exibicao_slug": "…", "editar": {"pagina": "…"}}` |
| `anoty` | Registro rápido por texto/voz (`anoty_pci`) | `{"aplicacao": "…"}` (opcional) |
| `extensao` | Bloco desenhado em JS pela app (ver abaixo) | `{"nome": "meu-bloco", "opcoes": {}}` |
| `aparelho` | Estado do aparelho para uso offline | `{}` |

Cores aceitas: `azul`, `verde`, `amarelo`, `vermelho`, `roxo`, `ciano`, `rosa`,
`laranja`, `cinza` ou um hex (`#2E7D32`).

**Ações (botões do bloco):** `link_pagina` (slug de outra página da
aplicação), `link_externo` (URL) ou `datasource` (chama um datasource
registrado por POST e recarrega os dados). Estilos: `primario`, `secundario`,
`sucesso`, `perigo`, `link`.

## Receitas comuns

- **Lista → editar → salvar.** Formulário com *Permite edição*, numa página
  `editar-produto` (modo Foco). Na exibição da lista, use
  `"editar": {"pagina": "editar-produto"}`: cada linha ganha um link "Editar",
  que abre o formulário com `?id=<id da linha>`.
- **Depois de salvar, abrir o detalhe.** No bloco formulário:
  `"apos_salvar": {"pagina": "detalhe-produto", "campo_id": "id"}`.
- **Página de detalhe.** Uma página aberta com `?id=` repassa esse id às
  exibições e aos datasources dela (`request.GET["id"]`). Ex.: detalhe do
  pedido com a exibição dos itens.
- **Página só online.** Desmarque *Disponível sem internet*.

## Settings opcionais

| Setting | Padrão | Para que serve |
| --- | --- | --- |
| `PAGINAS_PCI_MODELS_PERMITIDOS` | `[]` | Models liberados para consulta automática (alternativa ao `@allow_auto_query`) |
| `PAGINAS_PCI_OFFLINE_DIAS` | `7` | Por quantos dias a cópia das permissões vale sem rede (`0` = sem limite) |
| `PAGINAS_PCI_URL_SAIR` | `"logout"` | Nome da rota do botão "Sair" |
| `PAGINAS_PCI_CONTEXTO` | `""` | Caminho de uma função `(request) -> {"rotulo", "opcoes": [{"rotulo", "url", "ativo"}]}` para o seletor "Trocar" (ex.: setor ativo) |
| `PAGINAS_PCI_SERVICE_WORKER` | `False` | `True` = registra o Service Worker próprio. Só para apps **sem** SW (com SW, importe `paginas-pci-sw.js` no SW da app; ver `templates/paginas_pci/sw.js`) |

## Como funciona por dentro

O Django monta e protege, o React desenha e o Service Worker guarda.

```
navegador ──GET /produtos/inicio/──▶ pagina_view (login + permissão)
                                     │  HTML + JSON da página embutido
                                     ▼
                          React (main.tsx) desenha casca, seções e blocos
                                     │
            blocos com dados ──GET──▶ /api/paginas/dados/<id>/  (datasource ou auto_model)
            formulário ──fila──POST─▶ /api/formularios/<slug>/submit/
            exibição ─────────GET───▶ /api/exibicoes/<slug>/dados/
                                     │
             Service Worker guarda página, JS e JSON → abre sem internet
```

1. **Página.** A `pagina_view` confere login e permissão e devolve um HTML
   pequeno (`templates/paginas_pci/pagina.html`) com o JSON da página dentro.
   O JSON é montado pelo `serializacao.py`. Da configuração dos blocos, só a
   parte visual vai ao navegador; as consultas ficam no servidor.
2. **Tela.** O React lê o JSON e desenha a casca (barras e menus) e cada bloco
   com o componente do seu tipo. Formulário e exibição chegam com o schema
   embutido, então desenham sem outra chamada.
3. **Dados.** Tabela, KPI, gráfico etc. buscam as linhas na API do bloco.
   O resultado fica guardado no aparelho e aparece na hora na próxima vez,
   enquanto a rede atualiza.
4. **Envio.** Todo envio de formulário entra antes numa fila no aparelho
   (IndexedDB) e sai dela quando o servidor confirma. Sem internet, ele
   espera ali.
5. **Offline.** O Service Worker (`sw.js`) guarda as páginas e os arquivos do
   React. Tudo o que fica no aparelho tem um dono (cookie `pci_dono`) e é
   apagado quando outra pessoa entra.

### Mapa dos arquivos

**Backend**

| Arquivo | O que faz |
| --- | --- |
| `models.py` | Aplicação, página, seção, bloco, ação, menu e item de menu |
| `admin.py` | Admin com tudo aninhado: a página inteira é editada numa tela |
| `views.py` / `urls.py` | A página (`pagina_view`), o Service Worker e as APIs (dados e ação de bloco, menu, `/eu/`, preparo do offline) |
| `serializacao.py` | Monta o JSON da página (contrato em `frontend/src/tipos.ts`) |
| `registry.py` | Registro dos datasources (`@register_datasource`) |
| `auto_datasource.py` | Consulta automática por `auto_model`, só em models liberados |
| `permissoes.py` | Permissão de página e de item de menu (Django ou `pci_auth`) |
| `formularios.py`, `exibicoes.py`, `anoty.py` | Ligam os blocos aos componentes `formulario_pci`, `exibicao_pci` e `anoty_pci` |
| `dono.py` | Cookie `pci_dono` e `DonoDoCacheMiddleware` (de quem são os dados no aparelho) |
| `bundle.py` | Lê o manifest do Vite: quais JS/CSS incluir e quais guardar |
| `templates/paginas_pci/` | O HTML da página e o Service Worker |
| `static/paginas_pci/dist*` | Build do React (gerado, commitado) |

**Front-end (`frontend/src/`)**

| Pasta / arquivo | O que faz |
| --- | --- |
| `main.tsx` | Ponto de entrada: lê o JSON e monta a página |
| `tipos.ts` | Contrato do JSON (anda junto com `serializacao.py`) |
| `api.ts`, `contexto.tsx`, `hospedeira.ts` | Chamadas ao backend, estado da página e ganchos da app (`window.PaginasPCI`) |
| `casca/` | Barras, menu "Mais", botão "Registrar", usuário logado (`useEu`) e portão de permissão offline |
| `componentes/` | Peças da tela: página e seções, moldura do bloco, folha que sobe, avisos, lista de pendências |
| `blocos/` | Um componente por tipo de bloco (`index.ts` liga tipo → componente) |
| `cache/` | Dados guardados no aparelho e limpeza quando o usuário muda |
| `fila/` | Fila offline de envios (IndexedDB, reenvio com espera crescente, versão para o SW) |
| `hooks/` | Busca de dados do bloco com cache, esvaziar a fila, corrigir envio com erro |
| `estilos/` | CSS base, cores e classes `pci-x-*` das extensões |

## Mexer no front-end

```bash
cd paginas_pci/frontend
npm ci                 # antes: (cd ../../qrcode_pci/frontend && npm ci)
npm test && npm run typecheck
npm run build          # gera static/paginas_pci/dist — faça commit dele
```

Testes do backend: `python manage_testes.py test paginas_pci`.

## Extensões da app hospedeira

A app define `window.PaginasPCI` no `{% block head_extra %}` do template da
casca, **antes** do script do paginas_pci. Tudo é opcional. Tipos em
`frontend/src/hospedeira.ts`.

```html
{% block head_extra %}
<script>
  window.PaginasPCI = {
    getAuthHeaders: () => ({}),          // padrão: Bearer do localStorage "access_token"
    aoEnfileirar: (envio) => { ... },    // envio de criação que ficou na fila
    blocos: { 'meu-bloco': (elemento, contexto) => { ... } },
  };
</script>
{% endblock %}
```

### `aoEnfileirar(envio)`

Chamado quando um envio de **criação** de um bloco `formulario` fica na fila
do aparelho (sem conexão ou sessão expirada). Envio aceito pelo servidor ou
recusado (400) não chama.

- `envio.formulario`: slug do formulário;
- `envio.chave`: chave do envio na fila (UUID v4), a mesma enviada como
  `Idempotency-Key` — o handler do servidor pode usá-la como identificador
  gerado no aparelho;
- `envio.dados`: o que vai para o servidor;
- `envio.rotulos`: texto das opções escolhidas
  (`{"setor": "Horta", "itens": [{"produto": "Alface"}]}`).

Pode devolver (ou resolver) `{destino_offline: "<url>"}`: a casca abre esse
endereço em vez de ficar no formulário. Um erro no gancho só vira log: o envio
já está na fila.

### Bloco `extensao`

`configuracao = {"nome": "meu-bloco", "opcoes": {...}}` (`nome`: minúsculas,
números e hífen; `opcoes`: objeto opcional, vai inteiro para o navegador — nada
sigiloso). A casca desenha um contêiner e chama
`window.PaginasPCI.blocos[nome](elemento, contexto)`:

- `contexto.id`: `?id=` da página (ou `null`);
- `contexto.opcoes`: `configuracao.opcoes`;
- `contexto.notificar(tipo, texto)`: `sucesso`, `aviso` ou `erro`;
- `contexto.getAuthHeaders()`;
- `contexto.irPara(url)`.

A função pode devolver a limpeza (parar câmera, timers), chamada quando o bloco
sai da tela. Sem a extensão registrada, o bloco mostra "Bloco indisponível
neste serviço.". **Regra de negócio não vai na extensão**: ela desenha e chama
as APIs do serviço, que validam tudo.

Para o JS da extensão seguir o visual da casca, há classes globais com prefixo
`pci-x-` (`frontend/src/estilos/extensoes.css`): `pci-x-cartao`,
`pci-x-titulo`, `pci-x-texto`, `pci-x-mudo`, `pci-x-acoes`, `pci-x-botao`
(`--primario`, `--perigo`, `--bloco`), `pci-x-lista`, `pci-x-dados` (`dl`),
`pci-x-selo` (`--verde`, `--amarelo`, `--vermelho`, `--azul`), `pci-x-vazio`,
`pci-x-campo`, `pci-x-qr` e `pci-x-tela-cheia`.

Página com bloco `extensao` abre sem internet como qualquer outra (ver
"Offline"), com ou sem permissão de página. A extensão continua conferindo a
permissão nas APIs que chama.

## Offline

O que abre e o que funciona sem internet, e onde fica cada coisa:

- **Páginas**: toda página com **"Disponível sem internet"**
  (`Pagina.disponivel_offline`, ligado por padrão) é guardada pelo Service
  Worker depois de aberta (ou do pré-cache feito após o login). Página **sem
  permissão**: cache primeiro. Página **com permissão**: rede primeiro (até
  3 s) e, sem resposta, o cache. Desligue o campo para a página ser só online.
- **Portão de permissão no aparelho**: o cache é do aparelho, não do usuário.
  Antes de montar qualquer bloco de uma página com permissão, a casca confere
  a permissão com a cópia do `/api/paginas/eu/` do usuário atual. Sem cópia e
  sem rede: "precisa de internet na primeira vez". Cópia que não permite:
  "Você não tem acesso". A cópia vale `PAGINAS_PCI_OFFLINE_DIAS` dias sem
  renovação (padrão 7; `0` = sem limite), o que limita por quanto tempo uma
  permissão retirada ainda abre a página num aparelho sem rede. **O portão não
  é a segurança**: dados e envios são sempre conferidos pelo servidor.
- **Dados com dono**: blocos, exibições, opções de FK/M2M, registros de edição
  e a cópia do `/eu/` ficam no `localStorage` com o dono do cookie `pci_dono`
  (instale o `DonoDoCacheMiddleware`). Quando o usuário muda, tudo isso é
  apagado, as páginas com permissão saem do cache do SW e o pré-cache roda de
  novo com o novo usuário.
- **Edição (`?id=`)**: o registro aberto fica no aparelho. Sem rede, o
  formulário abre com a cópia ("Sem conexão — exibindo dados salvos…"). Uma
  exibição cujo link da linha (`editar`) abre uma página offline com
  formulário de edição guarda, com rede, os registros das linhas visíveis
  (até 25 por consulta, sem repetir os de menos de 1 h).
- **Preparar o aparelho**: depois do login, com rede, no máximo a cada 12 h,
  a casca baixa das páginas offline que o usuário pode abrir
  (`/api/paginas/preparar/`): a primeira página de opções dos formulários; a
  cópia offline de cada exibição (`?tudo=1`, até `Exibicao.offline_limite`:
  vazio = todos, `50` = os 50 primeiros na ordenação padrão, `0` = não
  baixa), sobre a qual busca, filtros, ordenação e páginas funcionam sem
  internet, com os registros de edição das primeiras linhas; e os dados dos
  blocos de tabela, KPI, gráfico e lista. Assim uma página abre sem internet
  com dados mesmo sem ter sido visitada antes. A folha "Mais" mostra "Pronto
  para usar sem internet".
- **Fila de envios**: todo envio de formulário entra na fila (IndexedDB) com o
  **dono** e só sai com a sessão desse usuário. Os de outro usuário do
  aparelho esperam ele entrar (o painel de pendências mostra só quantos são).
  A página esvazia a fila ao abrir, quando a rede volta e a cada 30 s. No
  Chromium, o SW também esvazia por Background Sync, com o dono lido do cookie.
- **Exige rede**: ações de bloco que não são formulário (botões com
  datasource), listas e exibições nunca abertas, exportar CSV.
