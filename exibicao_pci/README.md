# exibicao_pci — exibição de dados

O `exibicao_pci` mostra os registros de um model Django numa **tabela
pronta, configurada pelo Admin**. A tabela já vem com:

- busca e filtros por coluna;
- ordenação e paginação;
- totais no rodapé;
- escolha das colunas que aparecem;
- exportação CSV;
- cópia guardada no aparelho para ver sem internet.

Ela aparece nas telas pelo bloco `exibicao` do
[`paginas_pci`](../paginas_pci/README.md). É o par do
[`formulario_pci`](../formulario_pci/README.md): o formulário cadastra e a
exibição lista, com o link "Editar" ligando os dois.

## Tutorial: sua primeira lista

O exemplo usa o mesmo model do tutorial do formulário:

```python
# estoque/models.py
from exibicao_pci.auto_schema import allow_auto_exibicao

@allow_auto_exibicao                    # libera o model para exibição
class Produto(models.Model):
    nome = models.CharField("Nome", max_length=100)
    preco = models.DecimalField("Preço", max_digits=10, decimal_places=2)
    quantidade = models.PositiveIntegerField("Quantidade", default=0)
    fornecedor = models.ForeignKey(Fornecedor, on_delete=models.PROTECT)
    ativo = models.BooleanField("Ativo", default=True)
```

> Outro jeito de liberar é a setting `EXIBICAO_PCI_MODELS_PERMITIDOS = ["estoque.Produto"]`.

### 1. Instalar no serviço (uma vez só)

Copie a pasta `exibicao_pci/` para a raiz do serviço e:

```python
# config/settings.py
INSTALLED_APPS = [..., "paginas_pci", "exibicao_pci"]

# config/urls.py — antes do paginas_pci
path("", include("exibicao_pci.urls")),
```

```bash
python manage.py migrate exibicao_pci
```

### 2. Criar a exibição no Admin

Em **Exibições → Adicionar**:

| Campo | Exemplo | Para que serve |
| --- | --- | --- |
| Slug | `lista-produtos` | Nome que o bloco da página usa |
| Nome | Lista de produtos | Só para você reconhecer no Admin |
| Model Django | `estoque.Produto` | De onde vêm os dados |
| Colunas (auto) | `["nome", "preco", "quantidade", "fornecedor__nome"]` | Quais colunas e em que ordem. Vazio = todos os campos |
| Ordenação padrão | `nome` | `-quantidade` = maior primeiro |
| Linhas por página | `25` | |
| Busca | marcado | Caixa de busca |
| Filtros fixos | `[{"campo": "ativo", "valor": true}]` | Sempre aplicados: só os ativos |
| Permite exportar (CSV) | marcado | Botão "Exportar CSV" |
| Permissão | `app.view_produto` | Quem pode ver. Vazio = qualquer pessoa logada |

`fornecedor__nome` atravessa a FK e mostra o nome do fornecedor. Para isso,
o `Fornecedor` também precisa estar liberado.

### 3. Colocar numa página

No `paginas_pci`, numa página (ex.: `produtos`), adicione um bloco
**Exibição de dados** com:

```json
{"exibicao_slug": "lista-produtos"}
```

Abra a página. A tabela aparece com busca, ordenação ao tocar no cabeçalho e
paginação.

### 4. Ajustar colunas (opcional)

Na tela da exibição, em **Colunas**, adicione uma linha para cada coluna
que quiser mudar (o **Nome da coluna** é o mesmo da lista, ex.: `preco`).
Tudo o que ficar em branco continua como no model.

| Quero… | Faço |
| --- | --- |
| Mostrar `R$ 12,50` | **Formato**: `moeda` |
| Trocar o título da coluna | **Rótulo**: "Preço de venda" |
| Tirar a coluna da exibição | Desmarcar **Visível** |
| Filtro nessa coluna | Marcar **Filtrável** (texto: contém; número/data: de–até; sim/não; escolha) |
| Total no rodapé | **Totalizar**: `soma`, `media`, `min`, `max` ou `contagem` |
| Unidade ou casas fixas | **Config**: `{"sufixo": " kg"}`, `{"casas": 2}`, `{"casas_fixas": true}` |

### 5. Ligar ao formulário de edição (opcional)

Com um formulário de edição numa página `editar-produto` (veja o
[tutorial do formulário](../formulario_pci/README.md#edição-de-registros)):

```json
{"exibicao_slug": "lista-produtos", "editar": {"pagina": "editar-produto"}}
```

Cada linha ganha o link "Editar", que abre o formulário daquele registro.

### 6. Só os registros da pessoa (opcional)

Isso é regra do serviço e fica em código (ex.: `app/services/` ou `app/casca.py`,
importado no `AppConfig.ready()`):

```python
from exibicao_pci.registry import register_queryset_filter

@register_queryset_filter("lista-produtos")
def produtos_do_setor(queryset, request):
    return queryset.filter(setor=request.user.setor)
```

O filtro vale na tabela, nos totais e no CSV.

## Como funciona por dentro

```
Admin (Exibicao + colunas) ─┐
model Django (introspecção) ┴─▶ schema.py ──▶ embutido no JSON da página (paginas_pci)
                                                    │
                                  ExibicaoDados desenha a tabela na tela
                                                    │ ?pagina=&busca=&ordenar=&f.campo=
                                  GET /api/exibicoes/<slug>/dados/
                                                    ▼
                           consulta.py (só o permitido) → filtro do serviço → banco
```

1. **Colunas.** O `schema.py` junta o que o `auto_schema.py` leu do model
   com os ajustes do Admin. O resultado vai embutido na página: a tabela
   aparece antes de os dados chegarem.
2. **Dados.** A tela pede as linhas com busca, filtros, ordem e página na URL.
   O `consulta.py` só aceita o que as colunas permitem, aplica os filtros
   fixos e o filtro registrado pelo serviço, calcula os totais e devolve o
   JSON (ou o CSV).
3. **Offline.** O `paginas_pci` guarda no aparelho cada consulta já vista.
   Sem rede, ela aparece com o aviso "Sem conexão".

### Mapa dos arquivos

| Arquivo | O que faz |
| --- | --- |
| `models.py` | Exibição e ajustes de coluna |
| `admin.py` | Telas do Admin |
| `auto_schema.py` | Lê o model e descobre as colunas e tipos (só models liberados, inclusive os atravessados por FK) |
| `schema.py` | Monta as colunas finais e o que vai embutido na página |
| `consulta.py` | URL → consulta segura → linhas, totais ou CSV |
| `views.py` / `urls.py` | Endpoints de dados e de exportação |
| `registry.py` | Ganchos do serviço (filtro de registros, consulta base) |
| `permissoes.py` | Código de permissão (Django ou `pci_auth`) |
| `frontend/src/components/` | `ExibicaoDados` e as partes: tabela, busca, filtros, cabeçalho que ordena, paginação, seletor de colunas |
| `frontend/src/hooks/` | Busca dos dados (`useExibicao`), colunas escolhidas lembradas no aparelho, espera da digitação |
| `frontend/src/formatadores/` + `registry/` | Como cada tipo aparece (moeda, data, CPF…) |
| `frontend/src/dados/` | Monta a URL da consulta e da exportação |
| `frontend/src/types/` | Contrato com o backend |

## Referência do Admin

**Exibição**: `slug`, `auto_model` (`app.Model`), `campos_auto` (lista de
campos na ordem; vazio = todos menos a pk), ordenação padrão, linhas por
página, busca, filtros fixos (`[{"campo": "ativo", "valor": true}]`, só no
servidor), `permite_exportar` e `publica`.

**Colunas** (overrides opcionais): formato (`moeda`, `cpf`, `telefone`…),
rótulo, ordem, visível, ordenável, buscável (só texto), filtrável e
totalizar (`soma`, `media`, `min`, `max`, `contagem`). O campo `config` vai
para o formatador do front-end: `{"casas": 2}`, `{"prefixo": "R$ "}`,
`{"sufixo": " kg"}`, `{"largura": "8rem"}`.

**Colunas calculadas** (`Exibicao.colunas_calculadas`): operação entre dois
campos numéricos, feita no banco (`annotate`), depois das colunas auto:

```json
[{"nome": "valor_total", "label": "Valor total", "operacao": "multiplicar",
  "campos": ["quantidade", "detalhe_produto__preco_custo"], "casas": 2}]
```

`operacao`: `somar`, `subtrair`, `multiplicar` ou `dividir` (divisão por zero
e operando vazio dão célula vazia). Os `campos` aceitam caminhos por FK, com a
mesma whitelist das colunas. `nome` (minúsculo, sem `__`) não pode repetir um
campo do model nem outra coluna; `casas` de 0 a 6 (padrão 2). A coluna ordena,
totaliza no rodapé e sai no CSV; um override (`ExibicaoColuna` com o mesmo
`nome`) muda rótulo, formato (`moeda`), ordem, visibilidade, `totalizar` e
`config`. Nesta versão não tem busca nem filtro.

**Na página** (`paginas_pci`): um bloco do tipo `exibicao` com
`{"exibicao_slug": "lista-produtos", "editar": {"pagina": "cadastro-produto"}}`.
O `editar` é opcional e põe um link "Editar" em cada linha, que abre a
página do formulário com `?id=` (ver `Formulario.permite_edicao`). Uma
exibição privada não pode ir para uma página pública.

**Página de detalhe** (`?id=`): numa página aberta com `?id=<valor>`, o
`paginas_pci` repassa esse parâmetro (só ele) aos dados e ao CSV de todas as
exibições e blocos dinâmicos da página. O filtro registrado lê
`request.GET.get("id")` (ex.: os itens de um pedido); `id` não é filtro de
coluna. O cache offline separa por `id`. Formulário com `permite_edicao`
numa página com `?id=` abre em modo edição daquele registro: só ponha um
quando a página for a de editar o registro (ex.: atender um pedido, com a
exibição dos itens acima do formulário). Com `permite_criacao` desmarcado, o
formulário só edita: sem `?id=` mostra um aviso e o envio de criação dá 405. O bloco formulário aceita
`"apos_salvar": {"pagina": "<slug>", "campo_id": "<chave da resposta>"}`:
depois de um envio confirmado pelo servidor, abre `<slug>?id=<resposta[campo_id]>`.
Num formulário **sem** `permite_edicao`, `"id_preenche": "<campo do mestre>"`
faz o `?id=` da página virar o valor inicial desse campo na criação (ex.: nova
apresentação aberta a partir do produto); o servidor valida como qualquer envio.

**Decimais:** valor inteiro sai sem casas ("4"); fracionário, com as casas do
campo ("4,50"). `"casas_fixas": true` no `config` da coluna mostra sempre as
casas. Moeda não muda.

## Segurança

Nada que vem do navegador chega cru ao ORM:

- a busca só procura nas colunas buscáveis;
- os filtros valem só nas colunas filtráveis, com o operador do tipo do
  campo (texto `icontains`, número/data `__gte`/`__lte`, sim/não, escolha);
- a ordenação só aceita colunas ordenáveis ou a pk.

Filtro inválido devolve 400; ordenação desconhecida é ignorada.
`auto_model` e os filtros fixos nunca vão para o navegador. Para restringir
registros por usuário:

```python
from exibicao_pci.registry import register_queryset_filter

@register_queryset_filter("lista-produtos")
def produtos_da_empresa(queryset, request):
    return queryset.filter(empresa=request.user.empresa)
```

O filtro vale na listagem, nos totais e no CSV. Para trocar a consulta
base (manager próprio, `select_related` extra), use
`@register_exibicao_source("<slug>")`, que recebe `(request, exibicao)`.

## Endpoints

| URL | O que faz |
| --- | --- |
| `GET /api/exibicoes/<slug>/dados/?pagina=&busca=&ordenar=-campo&f.campo__gte=` | Página de linhas + totais |
| `GET /api/exibicoes/<slug>/exportar/?…&colunas=a,b` | CSV (`;`, BOM UTF-8, formato pt-BR), sem paginação |
| `GET /api/exibicoes/<slug>/dados/?tudo=1` | Cópia para usar sem internet: os primeiros `offline_limite` registros na ordenação padrão, numa página só, com `completo` |

**Sem internet.** O `paginas_pci` baixa a cópia `?tudo=1` de cada exibição das
páginas offline ao preparar o aparelho, e o front filtra, busca, ordena e
pagina sobre ela (`frontend/src/dados/local.ts`) quando não há rede nem a
consulta exata guardada. `Exibicao.offline_limite`: vazio = todos (até
`EXIBICAO_PCI_MAX_OFFLINE`, padrão 2000); `50` com ordenação `-data` = os 50
mais recentes; `0` = não baixa. O filtro registrado e a permissão valem como
na listagem.

Settings opcionais: `EXIBICAO_PCI_MAX_PAGINACAO` (padrão 200) e
`EXIBICAO_PCI_MAX_EXPORTACAO` (padrão 10 000 linhas; acima disso, 400 pedindo
para filtrar).

## Front-end (`frontend/`)

Pacote `@pci/exibicao-dados`: o componente `ExibicaoDados`, sem
dependências de runtime além do React e sem CSS (classes estáveis
`pci-exibicao-*`). O `paginas_pci` importa o código-fonte por alias e
injeta a fonte de dados com cache offline (`cache/exibicao.ts`) e os
estilos (`blocos.module.css`).

Quem injeta uma `FonteDados` própria:

- `buscar` deve rejeitar com um erro que tenha `status` numérico quando o
  servidor responder com erro (ex.: `ErroHttp`). Só erros sem `status`
  (falta de rede) mantêm na tela os dados salvos por `lerSalvos`; um
  401/403 mostra o erro.
- `exportar(url)` faz o GET do CSV com a mesma autenticação de `buscar`
  (o botão "Exportar CSV" baixa por ela). Sem ele, vai só o cookie de sessão.
- O cache de `lerSalvos` é do aparelho, não do usuário: apague-o quando o
  usuário mudar. O `paginas_pci` faz isso em `cache/dono.ts`.

```bash
cd exibicao_pci/frontend
npm install
npm test        # vitest + jsdom
npm run build   # dist/ (ESM, CJS, .d.ts)
cd playground && npm install && npm run dev   # tabela com dados em memória
```

Para mexer no visual ou no comportamento dentro das páginas, rode
`npm run build` em `paginas_pci/frontend` e faça commit do
`static/paginas_pci/dist`.

Testes do backend: `python manage_testes.py test exibicao_pci`.
