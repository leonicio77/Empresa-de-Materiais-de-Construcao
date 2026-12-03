import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigApi } from '../api';
import { atualizar } from '../fila/armazenamento';
import { descartar, enfileirar, listar } from '../fila/fila';
import { COMPONENTES_BLOCO } from '../blocos';
import { SEM_DATASOURCE, urlDeAcaoSegura } from '../blocos/dinamicos';
import { montarConfiguracao } from '../blocos/Grafico';
import { ProvedorPaginas } from '../contexto';
import type { Bloco, DadosPagina } from '../tipos';
import { ProvedorNotificacoes } from './Notificacoes';
import { Pagina } from './Pagina';

const api: ConfigApi = {
  urls: { dados: '/api/paginas/dados/0/', acao: '/api/paginas/acao/0/', csrf: '/api/paginas/csrf/', eu: '/api/paginas/eu/' },
  csrfToken: 'tok',
  getAuthHeaders: () => ({}),
};

function pagina(blocos: Bloco[]): DadosPagina {
  return {
    aplicacao: { slug: 'app', nome: 'App Teste', icone: 'bi-app', cor_primaria: '#123456', url_inicio: '/app/inicio/' },
    pagina: {
      id: 1, slug: 'inicio', titulo: 'Início', descricao_barra_titulo: '', meta_description: '', icone: 'bi-house',
      url: '/app/inicio/', modo: 'normal', publica: false,
    },
    menus: {
      principal: {
        titulo: 'Principal',
        itens: [{ titulo: 'Início', icone: '', url: '/app/inicio/', externo: false, ativo: true, permissao: '', fixo_celular: false, sub_itens: [] }],
      },
      registrar: { titulo: '', itens: [] },
    },
    secoes: [{ id: 1, titulo: 'Seção', subtitulo: '', colunas: [1, 1], css_classes: '', blocos }],
    urls: api.urls,
  };
}

const base = { titulo: '', subtitulo: '', css_classes: '', acoes: [] };

function renderizar(dados: DadosPagina) {
  return render(
    <ProvedorPaginas api={api} pagina={{ url: '/app/inicio/', titulo: 'Início' }}>
      <ProvedorNotificacoes>
        <Pagina dados={dados} />
      </ProvedorNotificacoes>
    </ProvedorPaginas>,
  );
}

function respostaJson(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
}

/** CSRF → 'tok'; POST → `post()`; resto (dados de blocos) → `{valor: 1}`. */
function mockRede(post: () => Response | Promise<Response>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (init?.method === 'POST') return post();
    if (String(url).endsWith('/csrf/')) return respostaJson({ csrf: 'tok' });
    return respostaJson({ valor: 1 });
  });
}

/** "Revisar" e depois o botão de envio na tela de revisão. */
async function confirmarEnvio(botao: RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Revisar/ }));
  });
  const confirmar = await screen.findByRole('button', { name: botao });
  await act(async () => {
    fireEvent.click(confirmar);
  });
}

async function preencherEEnviar(botao: RegExp, valor = 'Ana') {
  fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: valor } });
  await confirmarEnvio(botao);
}

describe('<Pagina>', () => {
  // O formulário é lazy: carrega o chunk antes, para os testes não dependerem do tempo de transformação.
  beforeAll(() => Promise.all([import('../blocos/FormularioDinamico'), import('../blocos/ExibicaoDinamica')]));
  beforeEach(async () => {
    localStorage.clear();
    window.history.replaceState(null, '', '/app/inicio/');
    for (const item of await listar()) await descartar(item.chave);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renderiza a casca, blocos estáticos e sanitiza o HTML do admin', () => {
    const { container } = renderizar(pagina([
      { ...base, id: 1, tipo: 'texto', dinamico: false, config: { conteudo: '<b>Oi</b><img src="x" onerror="alert(1)">' } },
      { ...base, id: 2, tipo: 'alerta', dinamico: false, config: { conteudo: 'Cuidado', tipo_alerta: 'danger' } },
    ]));

    expect(screen.getByRole('link', { name: 'App Teste' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Início/ }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('Oi').tagName).toBe('B');
    expect(container.querySelector('img')?.getAttribute('onerror')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Cuidado');
    // Atributos estáveis para as apps hospedeiras
    expect(container.querySelector('[data-bloco-id="1"][data-bloco-tipo="texto"].pci-bloco')).not.toBeNull();
  });

  it('seção em abas: um bloco por vez, pelo título, e lembra a aba na sessão', () => {
    sessionStorage.clear();
    const dados = pagina([
      { ...base, id: 1, titulo: 'Enviadas', tipo: 'texto', dinamico: false, config: { conteudo: 'Lista de enviadas' } },
      { ...base, id: 2, titulo: 'Recebidas', tipo: 'texto', dinamico: false, config: { conteudo: 'Lista de recebidas' } },
    ]);
    dados.secoes[0] = { ...dados.secoes[0]!, abas: true };
    renderizar(dados);

    const [enviadas, recebidas] = screen.getAllByRole('tab');
    expect(enviadas!.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Lista de enviadas')).toBeTruthy();
    expect(screen.queryByText('Lista de recebidas')).toBeNull(); // só monta quando abre

    fireEvent.click(recebidas!);
    expect(recebidas!.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Lista de recebidas')).toBeTruthy();
    expect(screen.getByText('Lista de enviadas').closest('[role="tabpanel"]')?.hasAttribute('hidden')).toBe(true);

    fireEvent.keyDown(recebidas!, { key: 'ArrowRight' });
    expect(enviadas!.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(recebidas!);
    cleanup();
    renderizar(dados);
    expect(screen.getAllByRole('tab')[1]!.getAttribute('aria-selected')).toBe('true');
  });

  it('carrega KPI formatado em pt-BR', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(respostaJson({ valor: 12345.5 }));
    renderizar(pagina([{ ...base, id: 5, tipo: 'kpi', dinamico: true, config: { cor: 'verde', sufixo: 'kg' } }]));

    expect(await screen.findByText('12.345,5')).toBeTruthy();
    expect(screen.getByText('kg')).toBeTruthy();
  });

  it('sem rede, o KPI mostra o valor salvo e de quando ele é', async () => {
    localStorage.setItem('pci_bloco_5_', JSON.stringify({ ts: Date.now() - 3 * 60 * 60_000, dados: { valor: 42 } }));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    renderizar(pagina([{ ...base, id: 5, tipo: 'kpi', dinamico: true, config: { cor: 'verde' } }]));

    expect(screen.getByText('42')).toBeTruthy();
    expect(await screen.findByText('Sem conexão — exibindo dados salvos há 3 h.')).toBeTruthy();
  });

  it('pagina a tabela pedindo a próxima página ao backend', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const pag = new URL(String(url), 'http://x').searchParams.get('pagina');
      return respostaJson({
        dados: [{ nome: `item-p${pag}`, ativo: pag === '1' }],
        total: 2, pagina: Number(pag), total_paginas: 2, campos: ['nome', 'ativo'], rotulos: ['Nome', 'Ativo'],
      });
    });
    renderizar(pagina([{ ...base, id: 7, tipo: 'tabela', dinamico: true, config: {} }]));

    expect(await screen.findByText('item-p1')).toBeTruthy();
    expect(screen.getByText('Sim')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Próxima/ }));
    expect(await screen.findByText('item-p2')).toBeTruthy();
    expect(String(fetchMock.mock.calls.at(-1)![0])).toBe('/api/paginas/dados/7/?pagina=2');
  });

  const exibicaoProdutos = {
    slug: 'produtos',
    nome: 'Produtos',
    dados_url: '/api/exibicoes/produtos/dados/',
    exportar_url: '/api/exibicoes/produtos/exportar/',
    schema: {
      colunas: [
        { name: 'nome', label: 'Nome', tipo: 'texto', ordenavel: true, buscavel: true, filtravel: false, filtro: null, totalizar: '' as const, config: {}, opcoes: null },
        { name: 'preco', label: 'Preço', tipo: 'moeda', ordenavel: true, buscavel: false, filtravel: false, filtro: null, totalizar: '' as const, config: {}, opcoes: null },
      ],
      busca: true, paginacao: 25, ordenacao_padrao: '', campo_id: 'id', exportar: true,
    },
  };

  it('bloco exibição: tabela do exibicao_pci, link Editar e exportação', async () => {
    // Uma resposta nova a cada chamada: a casca também busca /eu/ e consumiria o corpo de uma resposta única.
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      respostaJson({ linhas: [{ id: 3, nome: 'Parafuso', preco: '2.50' }], total: 1, pagina: 1, total_paginas: 1, ordenar: '', totais: {} }),
    );
    renderizar(pagina([{
      ...base, id: 8, tipo: 'exibicao', dinamico: false,
      config: { exibicao: exibicaoProdutos, editar: { url: '/app/cadastro/', campo_id: 'id' } },
    }]));

    expect(await screen.findByText('Parafuso')).toBeTruthy();
    expect(screen.getByText(/2,50/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Editar/ }).getAttribute('href')).toBe('/app/cadastro/?id=3');
    const urlsChamadas = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urlsChamadas).toContain('/api/exibicoes/produtos/dados/?pagina=1');
    expect(urlsChamadas.filter((u) => u.includes('/api/exibicoes/'))).toHaveLength(1);
    // Guardado no aparelho para a próxima visita (offline-first)
    expect(localStorage.getItem('pci_exibicao_/api/exibicoes/produtos/dados/?pagina=1')).toContain('Parafuso');

    // Exportação pela fonte da página (mesma autenticação dos dados), não por <a href>.
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:csv'), revokeObjectURL: vi.fn() });
    const baixar = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(new Response('Nome;Preço'));
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    await waitFor(() => expect(baixar).toHaveBeenCalled());
    expect(String(fetchMock.mock.calls.at(-1)![0])).toBe('/api/exibicoes/produtos/exportar/');
  });

  it('bloco exibição: link da linha usa rotulo e icone quando configurados', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      respostaJson({ linhas: [{ id: 3, nome: 'Parafuso', preco: '2.50' }], total: 1, pagina: 1, total_paginas: 1, ordenar: '', totais: {} }),
    );
    renderizar(pagina([{
      ...base, id: 8, tipo: 'exibicao', dinamico: false,
      config: { exibicao: exibicaoProdutos, editar: { url: '/app/p/', campo_id: 'id', rotulo: 'Ver', icone: 'bi-eye' } },
    }]));

    const link = await screen.findByRole('link', { name: /Ver/ });
    expect(link.getAttribute('href')).toBe('/app/p/?id=3');
    expect(link.querySelector('.bi-eye')).not.toBeNull();
    expect(screen.queryByRole('link', { name: /Editar/ })).toBeNull();
  });

  it('página com ?id=: o id vai aos dados da exibição e do bloco, e o cache separa por ele', async () => {
    window.history.replaceState(null, '', '/app/p/?id=42');
    try {
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
        String(url).includes('/api/exibicoes/')
          ? respostaJson({ linhas: [{ id: 3, nome: 'Parafuso', preco: '2.50' }], total: 1, pagina: 1, total_paginas: 1, ordenar: '', totais: {} })
          : respostaJson({ valor: 9 }),
      );
      renderizar(pagina([
        { ...base, id: 8, tipo: 'exibicao', dinamico: false, config: { exibicao: exibicaoProdutos } },
        { ...base, id: 9, tipo: 'kpi', dinamico: true, config: { cor: 'azul' } },
      ]));

      expect(await screen.findByText('Parafuso')).toBeTruthy();
      const urlsChamadas = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(urlsChamadas).toContain('/api/exibicoes/produtos/dados/?id=42&pagina=1');
      await waitFor(() => expect(fetchMock.mock.calls.map((c) => String(c[0]))).toContain('/api/paginas/dados/9/?id=42'));
      expect(localStorage.getItem('pci_exibicao_/api/exibicoes/produtos/dados/?id=42?pagina=1')).toContain('Parafuso');
      expect(localStorage.getItem('pci_exibicao_/api/exibicoes/produtos/dados/?pagina=1')).toBeNull();
      await waitFor(() => expect(localStorage.getItem('pci_bloco_9_id=42')).toContain('9'));

      Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:csv'), revokeObjectURL: vi.fn() });
      const baixar = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      fetchMock.mockResolvedValueOnce(new Response('Nome;Preço'));
      fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
      await waitFor(() => expect(baixar).toHaveBeenCalled());
      expect(String(fetchMock.mock.calls.at(-1)![0])).toBe('/api/exibicoes/produtos/exportar/?id=42');
    } finally {
      window.history.replaceState(null, '', '/app/inicio/');
    }
  });

  const urlsAnoty = {
    fluxos: '/api/anoty/fluxos/', enviar: '/api/anoty/enviar/', registros: '/api/anoty/registros/',
    entidades: '/api/anoty/entidades/', buscar: '/api/anoty/buscar/',
  };

  it('bloco ANÓTY: monta o anoty_pci com os fluxos da aplicação do bloco', async () => {
    document.cookie = 'pci_dono=ana-1; path=/';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).startsWith('/api/anoty/fluxos/')) {
        return respostaJson({
          aplicacoes: ['pecuaria'], setor: null,
          fluxos: [{ id: 5, nome: 'Parto', aplicacao: 'pecuaria', hint: '', passos: [] }],
        });
      }
      return respostaJson({});
    });
    renderizar(pagina([{
      ...base, id: 9, tipo: 'anoty', dinamico: false,
      config: { anoty: { urls: urlsAnoty, aplicacao: 'pecuaria' } },
    }]));

    expect(await screen.findByRole('button', { name: 'Parto' })).toBeTruthy();
    expect(screen.getByLabelText('Informações, uma por linha')).toBeTruthy();
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toContain('/api/anoty/fluxos/?aplicacao=pecuaria');
    document.cookie = 'pci_dono=; max-age=0; path=/';
  });

  it('bloco ANÓTY indisponível mostra o erro do servidor', async () => {
    renderizar(pagina([{
      ...base, id: 10, tipo: 'anoty', dinamico: false,
      config: { erro: 'O ANÓTY exige login: não pode ficar numa página pública.' },
    }]));
    expect(await screen.findByText('O ANÓTY exige login: não pode ficar numa página pública.')).toBeTruthy();
  });

  it('bloco exibição sem rede mostra os dados salvos', async () => {
    localStorage.setItem(
      'pci_exibicao_/api/exibicoes/produtos/dados/?pagina=1',
      JSON.stringify({ ts: Date.now() - 2 * 60 * 60_000, dados: { linhas: [{ id: 1, nome: 'Salvo', preco: '1' }], total: 1, pagina: 1, total_paginas: 1, ordenar: '' } }),
    );
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    renderizar(pagina([{ ...base, id: 8, tipo: 'exibicao', dinamico: false, config: { exibicao: exibicaoProdutos } }]));

    expect(await screen.findByText('Salvo')).toBeTruthy();
    expect(await screen.findByText('Sem conexão — exibindo dados salvos há 2 h.')).toBeTruthy();
  });

  it('bloco exibição com erro de configuração', () => {
    renderizar(pagina([{ ...base, id: 8, tipo: 'exibicao', dinamico: false, config: { erro: "Exibição 'x' não encontrada." } }]));
    expect(screen.getByRole('alert').textContent).toContain("Exibição 'x' não encontrada.");
  });

  const formularioCadastro = {
    slug: 'cadastro',
    nome: 'Cadastro',
    submit_url: '/api/formularios/cadastro/submit/',
    schema: {
      fields: [{ name: 'nome', type: 'text', label: 'Nome', required: true, options: null, fk: null, config: {} }],
      nested: [],
    },
  };

  it('renderiza o formulário, envia com chave de idempotência e recarrega os blocos dinâmicos', async () => {
    const fetchMock = mockRede(() => respostaJson({ id: 1 }, 201));
    renderizar(pagina([
      { ...base, id: 8, tipo: 'kpi', dinamico: true, config: { cor: 'azul' } },
      { ...base, id: 9, tipo: 'formulario', dinamico: false, config: { botao_texto: 'Salvar', formulario: formularioCadastro } },
    ]));
    await screen.findByText('1');
    expect((await screen.findByLabelText('Nome')).id).toBe('pci-form-9-nome');

    await preencherEEnviar(/Salvar/);

    expect(await screen.findByText('Dados enviados com sucesso.')).toBeTruthy();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(post[0]).toBe('/api/formularios/cadastro/submit/');
    expect(JSON.parse(String(post[1]!.body))).toEqual({ nome: 'Ana' });
    const headers = post[1]!.headers as Record<string, string>;
    expect(headers['X-CSRFToken']).toBe('tok');
    expect(headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('');
    expect(await listar()).toEqual([]);
    await waitFor(() => expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/dados/8/'))).toHaveLength(2));
  });

  it('mostra junto do campo o erro de validação devolvido pelo formulario_pci', async () => {
    mockRede(() => respostaJson({ nome: ['Já existe um cadastro com este nome.'] }, 400));
    renderizar(pagina([
      { ...base, id: 9, tipo: 'formulario', dinamico: false, config: { formulario: formularioCadastro } },
    ]));

    fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: 'Ana' } });
    await confirmarEnvio(/Enviar/);

    expect(await screen.findByText('Já existe um cadastro com este nome.')).toBeTruthy();
    expect(await listar()).toEqual([]);
  });

  it('sem rede, guarda o envio na fila e avisa', async () => {
    const fetchMock = mockRede(() => Promise.reject(new TypeError('Failed to fetch')));
    renderizar(pagina([{ ...base, id: 9, tipo: 'formulario', dinamico: false, config: { formulario: formularioCadastro } }]));

    await preencherEEnviar(/Enviar/);

    expect(await screen.findByText(/salvos no aparelho/)).toBeTruthy();
    expect(await listar()).toMatchObject([
      { estado: 'pendente', dados: { nome: 'Ana' }, pagina: { url: '/app/inicio/', titulo: 'Início' }, formulario: { slug: 'cadastro' } },
    ]);
    expect((screen.getByLabelText('Nome') as HTMLInputElement).value).toBe('');
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true);
  });

  it('com o navegador offline, nem tenta a rede', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchMock = mockRede(() => respostaJson({ id: 1 }, 201));
    renderizar(pagina([{ ...base, id: 9, tipo: 'formulario', dinamico: false, config: { formulario: formularioCadastro } }]));

    await preencherEEnviar(/Enviar/);

    expect(await screen.findByText(/salvos no aparelho/)).toBeTruthy();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    expect(await listar()).toHaveLength(1);
  });

  it('modo Corrigir: abre com os dados e erros do item e o substitui no envio', async () => {
    await enfileirar({
      chave: 'c9', url: formularioCadastro.submit_url, csrfUrl: '/api/paginas/csrf/', dados: { nome: 'Ana' },
      formulario: { slug: 'cadastro', nome: 'Cadastro' }, pagina: { url: '/app/inicio/', titulo: 'Início' },
    });
    await atualizar('c9', { estado: 'erro_validacao', erros: { nome: ['Já existe.'] } });
    window.history.replaceState(null, '', '/app/inicio/?corrigir=c9');
    const fetchMock = mockRede(() => respostaJson({ id: 2 }, 201));
    renderizar(pagina([{ ...base, id: 9, tipo: 'formulario', dinamico: false, config: { formulario: formularioCadastro } }]));

    expect(((await screen.findByLabelText('Nome')) as HTMLInputElement).value).toBe('Ana');
    expect(await screen.findByText('Já existe.')).toBeTruthy();

    await preencherEEnviar(/Enviar/, 'Bia');

    expect(await screen.findByText('Dados enviados com sucesso.')).toBeTruthy();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect((post[1]!.headers as Record<string, string>)['Idempotency-Key']).toBe('c9');
    expect(await listar()).toEqual([]);
    expect(window.location.search).toBe('');
  });

  it('formulário com FK carrega as opções do endpoint e envia o id escolhido', async () => {
    const formularioCompra = {
      ...formularioCadastro,
      schema: {
        fields: [{
          name: 'fornecedor', type: 'picker', label: 'Fornecedor', required: true, options: null, config: {},
          fk: { endpoint: '/api/formularios/cadastro/opcoes/fornecedor/', labelField: 'label' },
        }],
        nested: [],
      },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (init?.method === 'POST') return respostaJson({ id: 1 }, 201);
      if (String(url).endsWith('/csrf/')) return respostaJson({ csrf: 'tok' });
      return respostaJson({ opcoes: [{ value: 7, label: 'Acme Ltda' }], completo: true });
    });
    renderizar(pagina([{ ...base, id: 9, tipo: 'formulario', dinamico: false, config: { formulario: formularioCompra } }]));

    await screen.findByRole('option', { name: 'Acme Ltda' });
    fireEvent.change(screen.getByLabelText('Fornecedor'), { target: { value: '7' } });
    await confirmarEnvio(/Enviar/);

    expect(await screen.findByText('Dados enviados com sucesso.')).toBeTruthy();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(JSON.parse(String(post[1]!.body))).toEqual({ fornecedor: '7' });
    expect(localStorage.getItem('pci_opcoes_/api/formularios/cadastro/opcoes/fornecedor/')).toContain('Acme Ltda');
  });

  it('avisa quando a pendência a corrigir não existe mais', async () => {
    window.history.replaceState(null, '', '/app/inicio/?corrigir=sumiu');
    renderizar(pagina([{ ...base, id: 9, tipo: 'formulario', dinamico: false, config: { formulario: formularioCadastro } }]));

    expect(await screen.findByText(/já foi enviado ou foi descartado/)).toBeTruthy();
  });

  it('mostra o erro de configuração do bloco de formulário', () => {
    renderizar(pagina([
      { ...base, id: 9, tipo: 'formulario', dinamico: false, config: { erro: "Formulário 'x' não encontrado." } },
    ]));
    expect(screen.getByRole('alert').textContent).toContain("Formulário 'x' não encontrado.");
  });

  it('mostra o erro do servidor em vez de travar no carregamento', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(respostaJson({ erro: 'Datasource inexistente' }, 400));
    renderizar(pagina([{ ...base, id: 10, tipo: 'lista_cards', dinamico: true, config: {} }]));
    expect(await screen.findByText('Datasource inexistente')).toBeTruthy();
  });

  it('bloco registro: exibe título, campos, traço para null e só ações com URL local segura', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      respostaJson({
        titulo: 'Movimentação nº 42',
        campos: [
          { rotulo: 'Data', valor: '18/11/2026 10:30' },
          { rotulo: 'Observações', valor: null },
        ],
        acoes: [
          { rotulo: 'Receber itens', url: '/x/1/', variante: 'primario', icone: 'bi-box-arrow-in-down' },
          { rotulo: 'XSS', url: 'javascript:alert(1)' },
          { rotulo: 'Protocolo relativo', url: '//mal.com' },
          { rotulo: 'Externo', url: 'https://mal.com' },
          { rotulo: 'Vazia', url: '' },
        ],
      }),
    );
    renderizar(pagina([{ ...base, id: 11, tipo: 'registro', dinamico: true, config: {} }]));

    expect(await screen.findByText('Movimentação nº 42')).toBeTruthy();
    expect(screen.getByText('Data')).toBeTruthy();
    expect(screen.getByText('18/11/2026 10:30')).toBeTruthy();
    expect(screen.getByText('Observações')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Receber itens' });
    expect(link.getAttribute('href')).toBe('/x/1/');
    expect(link.querySelector('.bi-box-arrow-in-down')).not.toBeNull();
    expect(screen.queryByRole('link', { name: 'XSS' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Protocolo relativo' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Externo' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Vazia' })).toBeNull();
  });

  it('bloco registro vazio: mostra "Registro não encontrado." e nenhuma ação', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      respostaJson({ campos: [], acoes: [{ rotulo: 'Receber', url: '/x/1/' }] }),
    );
    renderizar(pagina([{ ...base, id: 11, tipo: 'registro', dinamico: true, config: {} }]));

    expect(await screen.findByText('Registro não encontrado.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Receber' })).toBeNull();
  });

  it('bloco registro sem datasource mostra mensagem de erro', () => {
    renderizar(pagina([{ ...base, id: 11, tipo: 'registro', dinamico: false, config: {} }]));
    expect(screen.getByRole('alert').textContent).toContain(SEM_DATASOURCE);
  });
});

describe('urlDeAcaoSegura (registro)', () => {
  it('aceita só caminhos locais iniciados por "/" e nunca "//"', () => {
    expect(urlDeAcaoSegura('/x/1/')).toBe(true);
    expect(urlDeAcaoSegura('/')).toBe(true);
    expect(urlDeAcaoSegura('//mal.com')).toBe(false);
    expect(urlDeAcaoSegura('/\\mal.com')).toBe(false);
    expect(urlDeAcaoSegura('https://mal.com')).toBe(false);
    expect(urlDeAcaoSegura('javascript:alert(1)')).toBe(false);
    expect(urlDeAcaoSegura('')).toBe(false);
    expect(urlDeAcaoSegura(null)).toBe(false);
  });
});

describe('montarConfiguracao (gráfico)', () => {
  it('colore fatias em gráficos circulares e séries nos demais', () => {
    const dados = { labels: ['a', 'b'], datasets: [{ label: 'Total', data: [1, 2] }], cores: ['#111', '#222'] };
    const pizza = montarConfiguracao({ ...dados, tipo_grafico: 'pie' }, 'bar');
    const barra = montarConfiguracao(dados, 'bar');

    expect(pizza.type).toBe('pie');
    expect(pizza.data.datasets[0]!.backgroundColor).toEqual(['#111', '#222']);
    expect(barra.type).toBe('bar');
    expect(barra.data.datasets[0]!.backgroundColor).toBe('#111');
  });
});

describe('bloco que quebra', () => {
  it('mostra o aviso só nele e o resto da página continua', () => {
    const original = COMPONENTES_BLOCO.texto;
    COMPONENTES_BLOCO.texto = () => { throw new Error('quebrou'); };
    const silenciar = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      renderizar(pagina([
        { ...base, id: 1, titulo: 'Quebrado', tipo: 'texto', dinamico: false, config: { conteudo: 'x' } },
        { ...base, id: 2, titulo: 'Inteiro', tipo: 'separador', dinamico: false, config: {} },
      ] as Bloco[]));
      expect(screen.getByText('Quebrado')).toBeTruthy();
      expect(screen.getByText(/não foi possível exibir este bloco/i)).toBeTruthy();
      expect(screen.getByText('Inteiro')).toBeTruthy();
    } finally {
      COMPONENTES_BLOCO.texto = original;
      silenciar.mockRestore();
    }
  });
});
