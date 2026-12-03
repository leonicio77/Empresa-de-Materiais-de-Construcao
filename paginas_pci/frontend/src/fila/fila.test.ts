import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contar, definirDono, descartar, enfileirar, listar, listarDoDono, novaChave, obter, observar, substituir } from './fila';
import { atualizar, lerDono } from './armazenamento';
import { classificar } from './envio';
import { enviarItem, esvaziar, proximaEspera } from './esvaziar';
import type { NovoItem } from './tipos';

function novoItem(chave = 'c1'): NovoItem {
  return {
    chave,
    url: '/servico/api/formularios/cadastro/submit/',
    csrfUrl: '/servico/api/paginas/csrf/',
    dados: { nome: 'Ana' },
    formulario: { slug: 'cadastro', nome: 'Cadastro' },
    pagina: { url: '/app/inicio/', titulo: 'Início' },
  };
}

beforeEach(async () => {
  for (const item of await listar()) await descartar(item.chave);
});
afterEach(() => vi.restoreAllMocks());

describe('armazenamento da fila', () => {
  it('enfileira como pendente e lista do mais antigo para o mais novo', async () => {
    const agora = vi.spyOn(Date, 'now');
    agora.mockReturnValue(2000);
    await enfileirar(novoItem('b'));
    agora.mockReturnValue(1000);
    await enfileirar(novoItem('a'));

    const itens = await listar();
    expect(itens.map((i) => i.chave)).toEqual(['a', 'b']);
    expect(itens[0]).toMatchObject({ estado: 'pendente', tentativas: 0, proximaTentativa: 0, dados: { nome: 'Ana' } });
  });

  it('substitui os dados e volta a pendente, limpando erros', async () => {
    await enfileirar(novoItem());
    await atualizar('c1', { estado: 'erro_validacao', erros: { nome: ['ruim'] }, tentativas: 3 });

    await substituir('c1', { nome: 'Bia' });

    expect(await obter('c1')).toMatchObject({ estado: 'pendente', tentativas: 0, dados: { nome: 'Bia' }, erros: undefined });
  });

  it('conta o total e os itens com problema', async () => {
    await enfileirar(novoItem('a'));
    await enfileirar(novoItem('b'));
    await atualizar('b', { estado: 'erro' });

    expect(await contar()).toEqual({ total: 2, comProblema: 1 });
  });

  it('avisa os observadores a cada mudança', async () => {
    const ouvinte = vi.fn();
    const parar = observar(ouvinte);
    await enfileirar(novoItem());
    await descartar('c1');
    parar();
    await enfileirar(novoItem('c2'));

    expect(ouvinte).toHaveBeenCalledTimes(2);
  });

  it('gera UUID v4 mesmo sem crypto.randomUUID (HTTP na rede local)', () => {
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      expect(novaChave()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true });
    }
  });
});

function respostaJson(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
}

/** GET do CSRF devolve 'tok'; POST chama `responder`. */
function mockFetch(responder: (init: RequestInit) => Response | Promise<Response>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) =>
    init?.method === 'POST' ? responder(init) : respostaJson({ csrf: 'tok' }),
  );
}

const posts = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');

describe('classificar', () => {
  it.each([
    [201, { id: 1 }, 'enviado'],
    [200, { offline: true, queued: true }, 'pendente'],
    [400, { nome: ['obrigatório'] }, 'erro_validacao'],
    [400, { erro: 'Handler inválido' }, 'erro'],
    [401, { erro: 'Autenticação necessária.' }, 'requer_login'],
    [403, { detail: 'CSRF' }, 'erro'],
    [404, {}, 'erro'],
    [408, {}, 'pendente'],
    [409, { erro: 'Envio em processamento.' }, 'pendente'],
    [429, {}, 'pendente'],
    [502, {}, 'pendente'],
  ])('%i %j → %s', (status, corpo, tipo) => {
    expect(classificar(status, corpo).tipo).toBe(tipo);
  });
});

describe('enviarItem', () => {
  it('envia com Idempotency-Key, CSRF do endpoint e auth; remove quando dá certo', async () => {
    const fetchMock = mockFetch(() => respostaJson({ id: 5 }, 201));
    await enfileirar(novoItem());

    const desfecho = await enviarItem('c1', { headers: { Authorization: 'Bearer t' } });

    expect(desfecho).toEqual({ tipo: 'enviado', resposta: { id: 5 } });
    expect(fetchMock.mock.calls[0]![0]).toBe('/servico/api/paginas/csrf/');
    const [url, init] = posts(fetchMock)[0]!;
    expect(url).toBe('/servico/api/formularios/cadastro/submit/');
    expect(init!.headers).toMatchObject({ 'Idempotency-Key': 'c1', 'X-CSRFToken': 'tok', Authorization: 'Bearer t' });
    expect(JSON.parse(String(init!.body))).toEqual({ nome: 'Ana' });
    expect(await listar()).toEqual([]);
  });

  it('guarda os erros de campo do 400', async () => {
    mockFetch(() => respostaJson({ nome: ['Já existe.'] }, 400));
    await enfileirar(novoItem());

    await enviarItem('c1');

    expect(await obter('c1')).toMatchObject({ estado: 'erro_validacao', erros: { nome: ['Já existe.'] } });
  });

  it('sem rede volta a pendente com backoff', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    vi.spyOn(Date, 'now').mockReturnValue(10_000);
    await enfileirar(novoItem());

    const desfecho = await enviarItem('c1');

    expect(desfecho?.tipo).toBe('pendente');
    expect(await obter('c1')).toMatchObject({ estado: 'pendente', tentativas: 1, proximaTentativa: 15_000 });
  });

  it('timeout conta como sem rede', async () => {
    mockFetch((init) => new Promise((_, rejeitar) => {
      init.signal!.addEventListener('abort', () => rejeitar(new DOMException('abortado', 'AbortError')));
    }));
    await enfileirar(novoItem());

    expect((await enviarItem('c1', { timeoutMs: 10 }))?.tipo).toBe('pendente');
  });

  it('401 fica em requer_login, com backoff', async () => {
    mockFetch(() => respostaJson({ erro: 'Autenticação necessária.' }, 401));
    await enfileirar(novoItem());

    await enviarItem('c1');

    expect(await obter('c1')).toMatchObject({ estado: 'requer_login', tentativas: 1 });
  });
});

describe('esvaziar', () => {
  it('respeita o backoff, a não ser com ignorarEspera', async () => {
    const fetchMock = mockFetch(() => respostaJson({ id: 1 }, 201));
    await enfileirar(novoItem());
    await atualizar('c1', { proximaTentativa: Date.now() + 60_000 });

    expect(await esvaziar()).toEqual({ enviados: 0, restantes: 1, pendentes: 1 });
    expect(posts(fetchMock)).toHaveLength(0);

    expect(await esvaziar({ ignorarEspera: true })).toEqual({ enviados: 1, restantes: 0, pendentes: 0 });
  });

  it('para no primeiro envio sem rede', async () => {
    const fetchMock = mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    await enfileirar(novoItem('a'));
    await enfileirar(novoItem('b'));

    await esvaziar();

    expect(posts(fetchMock)).toHaveLength(1);
  });

  it('não reenvia erros finais nem de validação', async () => {
    const fetchMock = mockFetch(() => respostaJson({ id: 1 }, 201));
    await enfileirar(novoItem('a'));
    await enfileirar(novoItem('b'));
    await atualizar('a', { estado: 'erro' });
    await atualizar('b', { estado: 'erro_validacao' });

    expect(await esvaziar({ ignorarEspera: true })).toEqual({ enviados: 0, restantes: 2, pendentes: 0 });
    expect(posts(fetchMock)).toHaveLength(0);
  });

  it('recupera item preso em enviando há mais de 60 s, mas não um envio em andamento', async () => {
    const fetchMock = mockFetch(() => respostaJson({ id: 1 }, 201));
    await enfileirar(novoItem('preso'));
    await enfileirar(novoItem('andando'));
    await atualizar('preso', { estado: 'enviando', enviandoDesde: Date.now() - 61_000 });
    await atualizar('andando', { estado: 'enviando', enviandoDesde: Date.now() });

    await esvaziar();

    expect(posts(fetchMock)).toHaveLength(1);
    expect((await listar()).map((i) => i.chave)).toEqual(['andando']);
  });

  it('busca o CSRF uma vez por serviço', async () => {
    const fetchMock = mockFetch(() => respostaJson({ id: 1 }, 201));
    await enfileirar(novoItem('a'));
    await enfileirar(novoItem('b'));

    await esvaziar();

    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/csrf/'))).toHaveLength(1);
  });

  it('backoff dobra e para em 5 minutos', () => {
    expect([0, 1, 2].map(proximaEspera)).toEqual([5_000, 10_000, 20_000]);
    expect(proximaEspera(20)).toBe(300_000);
  });
});

describe('fila com dono', () => {
  const ok = () => new Response(JSON.stringify({ id: 1 }), { status: 201, headers: { 'Content-Type': 'application/json' } });
  const csrf = async () => 'tok';

  afterEach(async () => {
    // Volta ao "sem dono" para não afetar os outros testes.
    await definirDono('');
  });

  it('grava o dono atual no envio', async () => {
    await definirDono('ana');
    const item = await enfileirar(novoItem());
    expect(item.dono).toBe('ana');
    expect((await obter('c1'))?.dono).toBe('ana');
  });

  it('esvaziar só manda os do dono atual e os sem dono', async () => {
    await definirDono('ana');
    await enfileirar(novoItem('da-ana'));
    await definirDono('');
    await enfileirar(novoItem('sem-dono'));
    await definirDono('bia');
    await enfileirar(novoItem('da-bia'));

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    const r = await esvaziar({ csrf, ignorarEspera: true });

    expect(r.enviados).toBe(2);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect((await listar()).map((i) => i.chave)).toEqual(['da-ana']);
    // O SW passa o dono do cookie: com o da Ana, sai o dela.
    expect((await esvaziar({ csrf, ignorarEspera: true, dono: 'ana' })).enviados).toBe(1);
  });

  it('lista e conta só os do dono; os de outros aparecem só como número', async () => {
    await definirDono('ana');
    await enfileirar(novoItem('a1'));
    await enfileirar(novoItem('a2'));
    await definirDono('bia');
    await enfileirar(novoItem('b1'));

    const r = await listarDoDono();
    expect(r.itens.map((i) => i.chave)).toEqual(['b1']);
    expect(r.deOutros).toBe(2);
    expect(await contar()).toEqual({ total: 1, comProblema: 0 });
  });

  it('o dono fica no aparelho para o SW (IndexedDB)', async () => {
    await definirDono('ana');
    expect(await lerDono()).toBe('ana');
  });
});
