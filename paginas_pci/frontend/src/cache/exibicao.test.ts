import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigApi } from '../api';
import { chaveCopiaOffline, chaveExibicao, criarFonteDados, guardarCopiaOffline, SEM_CONEXAO_SEM_DADOS } from './exibicao';

const api: ConfigApi = {
  urls: { dados: '/api/paginas/dados/0/', acao: '/api/paginas/acao/0/', csrf: '/api/paginas/csrf/', eu: '/api/paginas/eu/' },
  csrfToken: '',
  getAuthHeaders: () => ({ Authorization: 'Bearer t' }),
};

const URL_DADOS = '/api/exibicoes/produtos/dados/';
const params = { pagina: 2, busca: 'par', ordenar: '-preco', filtros: { preco__gte: '10' } };
const resposta = { linhas: [{ id: 1 }], total: 1, pagina: 2, total_paginas: 2, ordenar: '-preco' };

function respostaJson(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('criarFonteDados', () => {
  it('busca com a query da consulta e auth, e guarda por consulta', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(respostaJson(resposta));
    const fonte = criarFonteDados(api);

    expect(fonte.lerSalvos!(URL_DADOS, params)).toBeNull();
    expect(await fonte.buscar(URL_DADOS, params, new AbortController().signal)).toEqual(resposta);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${URL_DADOS}?pagina=2&busca=par&ordenar=-preco&f.preco__gte=10`);
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer t');
    expect(chaveExibicao(URL_DADOS, params)).toBe(`pci_exibicao_${URL_DADOS}?pagina=2&busca=par&ordenar=-preco&f.preco__gte=10`);
    expect(fonte.lerSalvos!(URL_DADOS, params)?.dados).toEqual(resposta);
    expect(fonte.lerSalvos!(URL_DADOS, { ...params, pagina: 1 })).toBeNull();
  });

  it('sem rede: mensagem própria; erro do servidor passa adiante', async () => {
    const fonte = criarFonteDados(api);
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(fonte.buscar(URL_DADOS, params, new AbortController().signal)).rejects.toThrow(SEM_CONEXAO_SEM_DADOS);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(respostaJson({ erro: 'Filtro inválido.' }, 400));
    await expect(fonte.buscar(URL_DADOS, params, new AbortController().signal)).rejects.toMatchObject({
      message: 'Filtro inválido.',
      status: 400,
    });
  });

  it('401/403: apaga o que estava salvo para a consulta', async () => {
    const fonte = criarFonteDados(api);
    localStorage.setItem(chaveExibicao(URL_DADOS, params), JSON.stringify({ ts: 1, dados: resposta }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(respostaJson({ erro: 'Não autenticado.' }, 401));
    await expect(fonte.buscar(URL_DADOS, params, new AbortController().signal)).rejects.toMatchObject({ status: 401 });
    expect(fonte.lerSalvos!(URL_DADOS, params)).toBeNull();
  });

  it('consulta nunca vista sai da cópia offline, e a mais recente vale', async () => {
    const schema = {
      colunas: [{ name: 'nome', label: 'Nome', tipo: 'texto', ordenavel: true, buscavel: true, filtravel: false, filtro: null, totalizar: '' as const, config: {}, opcoes: null }],
      busca: true, paginacao: 1, ordenacao_padrao: '', campo_id: 'id', exportar: false,
    };
    const copia = { linhas: [{ id: 1, nome: 'Alface' }, { id: 2, nome: 'Couve' }], total: 2, pagina: 1, total_paginas: 1, ordenar: '', completo: true };
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(respostaJson(copia));
    await guardarCopiaOffline(api, URL_DADOS);
    const consulta = { pagina: 1, busca: 'couve', ordenar: '', filtros: {} };

    expect(criarFonteDados(api).lerSalvos!(URL_DADOS, consulta)).toBeNull(); // sem schema, só a exata
    const fonte = criarFonteDados(api, undefined, schema);
    expect(fonte.lerSalvos!(URL_DADOS, consulta)?.dados).toMatchObject({ linhas: [{ id: 2, nome: 'Couve' }], total: 1 });

    // A consulta exata vista depois da cópia ganha dela.
    localStorage.setItem(chaveExibicao(URL_DADOS, consulta), JSON.stringify({ ts: Date.now() + 1000, dados: resposta }));
    expect(fonte.lerSalvos!(URL_DADOS, consulta)?.dados).toEqual(resposta);

    // 403: a cópia também sai.
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(respostaJson({ erro: 'Sem permissão' }, 403));
    await expect(fonte.buscar(URL_DADOS, consulta, new AbortController().signal)).rejects.toThrow();
    expect(localStorage.getItem(chaveCopiaOffline(URL_DADOS))).toBeNull();
  });

  it('exportar manda a autenticação da página', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('a;b'));
    await criarFonteDados(api).exportar!('/api/exibicoes/produtos/exportar/?busca=par');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/exibicoes/produtos/exportar/?busca=par');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer t');
  });
});
