# formulario_pci — formulários dinâmicos

O `formulario_pci` cria formulários **a partir de um model Django, pelo
Admin**. Você aponta o model e ele lê os campos (tipos, rótulos,
obrigatórios, opções de FK) e monta o formulário. O que o model não diz
(máscara de CPF, rótulo diferente, campo escondido, ordem) você ajusta no
Admin, campo a campo.

Quem desenha o formulário na tela é o bloco `formulario` do
[`paginas_pci`](../paginas_pci/README.md). Aqui ficam a configuração, a
validação e a gravação. Por isso o formulário já ganha casca, uso sem
internet e fila de envios.

O que ele faz:

- criação e edição de registros;
- linhas repetidas (ex.: itens de um pedido);
- formulário em etapas (várias telas);
- campos que aparecem só em certas condições;
- campos calculados;
- leitura de QR Code;
- envio de arquivos (só com internet);
- validação no servidor e envio offline sem duplicar registros.

## Tutorial: seu primeiro formulário

O exemplo usa este model:

```python
# estoque/models.py
from formulario_pci.auto_schema import allow_auto_form

@allow_auto_form                       # libera o model para o formulário
class Produto(models.Model):
    nome = models.CharField("Nome", max_length=100)
    preco = models.DecimalField("Preço", max_digits=10, decimal_places=2)
    quantidade = models.PositiveIntegerField("Quantidade", default=0)
    fornecedor = models.ForeignKey(Fornecedor, on_delete=models.PROTECT)
    ativo = models.BooleanField("Ativo", default=True)
```

> O `Fornecedor` também precisa estar liberado (`@allow_auto_form`) para
> aparecer como lista de opções. Outro jeito de liberar models é a setting
> `FORMULARIO_PCI_MODELS_PERMITIDOS = ["estoque.Produto", "estoque.Fornecedor"]`.

### 1. Instalar no serviço (uma vez só)

Copie a pasta `formulario_pci/` para a raiz do serviço (ele precisa do
`paginas_pci` para aparecer na tela) e:

```python
# config/settings.py
INSTALLED_APPS = [..., "paginas_pci", "formulario_pci"]

# config/urls.py — antes do paginas_pci
path("", include("formulario_pci.urls")),
```

```bash
python manage.py migrate formulario_pci
```

### 2. Criar o formulário no Admin

Em **Formulários → Adicionar**:

| Campo | Exemplo | Para que serve |
| --- | --- | --- |
| Slug | `cadastro-produto` | Nome que o bloco da página usa |
| Nome | Cadastro de produto | Só para você reconhecer no Admin |
| Model Django | `estoque.Produto` | De onde vêm os campos |
| Campos incluídos | `["nome", "preco", "quantidade", "fornecedor"]` | Quais campos e em que ordem. Vazio = todos |
| Permissão | `app.add_produto` | Quem pode enviar. Vazio = qualquer pessoa logada |

Salve. O formulário já tem os quatro campos com tipo, rótulo e
obrigatoriedade lidos do model, e o `fornecedor` vira uma lista de opções.

### 3. Colocar numa página

No `paginas_pci`, crie uma página (de preferência no **modo Foco**, ex.:
`novo-produto`) e adicione um bloco **Formulário de entrada** com:

```json
{"formulario_slug": "cadastro-produto", "botao_texto": "Salvar produto"}
```

Abra a página, preencha e envie. O registro aparece no admin do `Produto`.
Sem internet, o envio fica na fila do aparelho ("Aguardando conexão") e sai
sozinho depois.

### 4. Ajustar campos (opcional)

Na tela do formulário, em **Campos do Formulário**, adicione uma linha
para cada campo que quiser mudar. O **Nome do campo** precisa ser o nome
dele no model. Tudo o que ficar em branco continua como no model.

| Quero… | Faço |
| --- | --- |
| Trocar o rótulo | **Label**: "Preço de venda" |
| Tornar obrigatório (ou não) | **Obrigatório** sim/não |
| Mudar a ordem | **Ordem** |
| Esconder | Desmarcar **Visível** |
| Mostrar sem deixar alterar | **Só leitura** |
| Usar máscara | **Tipo**: `cpf`, `cnpj`, `telefone`, `preco` ou `peso` |
| Ler QR Code | **Tipo**: `qrcode` |
| Limitar as opções de uma lista | **Config**: `{"opcoes": [{"value": "kg", "label": "Quilo"}]}` |

## Mais recursos

### Linhas repetidas (inline)

Para um pedido com vários itens (`ItemPedido.pedido` com
`related_name="itens"`), em **Inlines do Formulário** adicione:

- **Relação**: `itens`;
- **Label**: "Itens";
- **Mínimo de linhas** e **Máximo de linhas**, se quiser limitar.

Cada linha usa os campos do `ItemPedido`. O vínculo com o pedido é
preenchido pelo servidor. Os campos da linha são ajustados na tela do
inline (**Campos do Inline**), do mesmo jeito do passo 4.

### Etapas

Cadastre **Etapas do Formulário** (ex.: "Dados", "Itens", "Revisão") e, em
cada campo ou inline, escolha a etapa. O que ficar sem etapa vai para a
primeira. Sem etapas, o formulário é uma tela só.

### Campo que aparece só às vezes

No campo, **Mostrar se**:

```json
{"campo": "houve_parada", "valores": [true]}
```

O campo só aparece quando `houve_parada` estiver marcado. O que está escondido
não é gravado. Variações:

- `"negar": true` inverte a condição;
- `"via": "unidade_medida__sigla"` olha um atributo do item escolhido numa
  lista. Ex.: mostrar o campo "peso" só se a unidade do produto for "kg".

### Campo calculado

No campo, **Fórmula**:

```
peso_final - peso_inicial
quantidade * preco             (numa linha de inline)
soma(itens.subtotal)           (no mestre, somando as linhas)
```

O campo fica só leitura, a tela mostra a conta enquanto a pessoa digita e o
servidor recalcula ao gravar. Operações: `+ - * /`, parênteses e `soma()`.

### Edição de registros

Marque **Permite edição** no formulário. Numa lista do
[`exibicao_pci`](../exibicao_pci/README.md), use
`"editar": {"pagina": "editar-produto"}`: cada linha ganha o link "Editar",
que abre o formulário preenchido (`?id=`) e salva com PUT.

- **Permite criação** desmarcado: o formulário só edita (ex.: "atender pedido").
- **Linhas fixas** no inline: na edição, as linhas são as do registro, sem
  incluir nem remover.
- Sem filtro, qualquer pessoa logada edita qualquer registro do model. Para
  restringir, registre um `@register_edit_filter` (veja abaixo).

### Opções do bloco na página

```json
{
  "formulario_slug": "cadastro-pedido",
  "botao_texto": "Enviar pedido",
  "apos_salvar": {"pagina": "detalhe-pedido", "campo_id": "id"},
  "id_preenche": "produto"
}
```

- `apos_salvar`: depois de salvo, abre `detalhe-pedido?id=<id do novo registro>`;
- `id_preenche`: numa página aberta com `?id=5`, o campo `produto` já vem
  com 5 (ex.: "nova apresentação" a partir de um produto).

### Arquivos

Campo `FileField` vira tipo `arquivo`. Esse envio vai direto ao servidor
(não entra na fila offline). Limites na **Config** do campo:
`{"aceitar": ".pdf,.xml", "max_mb": 5}`.

## Regras do serviço (código Python)

Quando o Admin não basta, registre funções no serviço, por exemplo em
`app/services/formulario_handlers.py`, importado no `AppConfig.ready()`. A
regra de negócio fica em `app/services/`, não no componente.

```python
from formulario_pci.registry import (
    register_form_handler, register_options_filter,
    register_edit_filter, register_edit_handler, register_edit_initial,
)

# Gravar do seu jeito (ponha o nome em "Handler de submit" no Admin)
@register_form_handler("cadastro_produto_com_auditoria")
def cadastrar(dados, request):
    produto = Produto.objects.create(**dados, criado_por=request.user)
    return {"id": produto.pk}            # ValueError → 400, PermissionError → 403

# Limitar as opções de uma lista (vale na tela e no envio)
@register_options_filter("cadastro-produto", "fornecedor")
def fornecedores_ativos(queryset, request):
    return queryset.filter(ativo=True)

# Quem pode editar o quê (fora do filtro = 404)
@register_edit_filter("cadastro-pedido")
def pedidos_do_usuario(queryset, request):
    return queryset.filter(criado_por=request.user)

# Edição com handler próprio (mesmo nome do handler de submit)
@register_edit_handler("cadastro_produto_com_auditoria")
def editar(instancia, dados, removidos, request):
    ...
    return {"id": instancia.pk}

# Valores sugeridos ao abrir a edição (não grava nada)
@register_edit_initial("atender-pedido")
def sugerir(dados, instancia, request):
    for linha in dados["itens"]:
        linha["quantidade_atendida"] = linha["quantidade_atendida"] or 0
    return dados
```

## Como funciona por dentro

```
Admin (Formulario + overrides) ─┐
model Django (introspecção) ────┴─▶ schema.py ──▶ embutido no JSON da página (paginas_pci)
                                                        │
                                       DynamicForm desenha e valida na tela
                                                        │ fila offline
                                       POST /api/formularios/<slug>/submit/
                                                        ▼
                         views.py (acesso, Idempotency-Key) → gravacao.py → banco
```

1. **Schema.** O `schema.py` junta o que o `auto_schema.py` leu do model com
   os ajustes do Admin e as regras (condição e fórmula). O resultado vai
   embutido na página: não há API de schema, e por isso o formulário abre
   offline.
2. **Tela.** O `DynamicForm` (React) desenha cada campo pelo seu tipo, valida
   enquanto a pessoa digita e mostra e esconde campos ou calcula valores com
   as mesmas regras do servidor.
3. **Envio.** O `paginas_pci` põe o envio na fila e manda com uma
   `Idempotency-Key`. O `views.py` confere acesso e se aquela chave já foi
   gravada. O `gravacao.py` valida de novo (o servidor é a referência), limpa
   os campos escondidos, recalcula as fórmulas e grava mestre e linhas numa
   transação. Com handler registrado, a gravação é dele.

### Mapa dos arquivos

| Arquivo | O que faz |
| --- | --- |
| `models.py` | Formulário, ajustes de campo, etapas, inlines e o registro de envios já processados |
| `admin.py` | Telas do Admin |
| `auto_schema.py` | Lê o model e descobre os campos e tipos (só models liberados) |
| `schema.py` | Monta o schema final (model + ajustes + etapas + inlines + regras) |
| `regras.py` / `formula.py` | Campo condicional e campo calculado (a fórmula vira uma árvore, sem `eval`) |
| `gravacao.py` | Valida e grava mestre e linhas |
| `views.py` / `urls.py` | Envio, opções das listas e leitura/gravação na edição |
| `registry.py` | Ganchos do serviço (handlers, filtros de opções e de edição) |
| `permissoes.py` | Código de permissão (Django ou `pci_auth`) |
| `management/commands/` | `limpar_envios_processados` |
| `frontend/src/components/` | `DynamicForm`, um componente por tipo de campo (`fields/`), linhas repetidas (`inline/`), etapas e revisão |
| `frontend/src/registry/` | Liga cada tipo de campo ao seu componente |
| `frontend/src/validation/` | Validação na tela a partir do schema (zod) |
| `frontend/src/regras/` | Condição e fórmula em TypeScript, com os mesmos casos de teste do Python |
| `frontend/src/types/` | Contrato do schema com o backend |

## Referência

### Tipos de campo

| Tipo | Vem de | Tela |
| --- | --- | --- |
| `text`, `textarea`, `email` | `CharField`, `TextField`, `EmailField` | texto |
| `number` | `IntegerField` | número inteiro |
| `preco` | `DecimalField`, `FloatField` | número com casas |
| `peso` | só por override no Admin | número com casas |
| `checkbox` | `BooleanField` | sim/não |
| `data` | `DateField` | data |
| `picker` | `ForeignKey`, `OneToOneField`, campo com `choices` | lista de opções (com busca) |
| `multi` | `ManyToManyField` | várias opções |
| `arquivo` | `FileField` | arquivo (só online) |
| `telefone`, `cpf`, `cnpj`, `qrcode` | só por override no Admin | máscara / leitor de QR |

Campos sem tipo equivalente (`DateTimeField`, `JSONField` etc.) ficam de fora.

### Endpoints

| URL | O que faz |
| --- | --- |
| `POST /api/formularios/<slug>/submit/` | Cria. Resposta `{"id": …}` (201) ou erros por campo (400) |
| `GET /api/formularios/<slug>/opcoes/<campo>/?busca=&ids=&limite=` | Opções de um campo de lista |
| `GET`/`PUT /api/formularios/<slug>/registro/<pk>/` | Lê e salva um registro (edição) |

O schema não tem endpoint próprio: ele vai embutido no JSON da página do
`paginas_pci`.

**Sem duplicar envios:** a fila offline manda o header `Idempotency-Key`
(UUID). Se a mesma chave chegar de novo, o servidor devolve a resposta
original em vez de gravar outra vez. Os registros dessas chaves são apagados
por `python manage.py limpar_envios_processados` (rode por cron, uma vez por
dia). O prazo é `FORMULARIO_PCI_IDEMPOTENCIA_DIAS` (padrão 30), que precisa
ser maior que o tempo que um aparelho fica offline.

### Settings

| Setting | Padrão | Para que serve |
| --- | --- | --- |
| `FORMULARIO_PCI_MODELS_PERMITIDOS` | `[]` | Models liberados (alternativa ao `@allow_auto_form`) |
| `FORMULARIO_PCI_IDEMPOTENCIA_DIAS` | `30` | Prazo da limpeza dos envios processados |

## Front-end (`frontend/`)

Pacote `@pci/formulario-dinamico`: o componente React `DynamicForm`, que o
`paginas_pci` importa pelo código-fonte. As regras de condição e fórmula têm
uma cópia em TypeScript (`src/regras/`) com os mesmos casos de teste do
Python (`casos_formula.json`).

```bash
cd formulario_pci/frontend
npm ci                     # antes: (cd ../../qrcode_pci/frontend && npm ci)
npm test
cd playground && npm install && npm run dev   # formulário de exemplo no navegador
```

Mudou algo que aparece nas páginas? Rode `npm run build` em
`paginas_pci/frontend` e faça commit do `static/paginas_pci/dist`.

Testes do backend: `python manage_testes.py test formulario_pci`.
