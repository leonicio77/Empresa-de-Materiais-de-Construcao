import { afterEach, describe, expect, it, vi } from 'vitest';
import { comQuery, fontePadrao, paramsParaExportacao, paramsParaQuery } from './consulta';

const base = { pagina: 2, busca: 'abc', ordenar: '-valor', filtros: { 'valor__gte': '10', situacao: 'A', vazio: ' ' } };

afterEach(() => vi.restoreAllMocks());

describe('consulta', () => {
  it('query estável (chave de cache), sem filtros vazios', () => {
    expect(paramsParaQuery(base).toString()).toBe('pagina=2&busca=abc&ordenar=-valor&f.situacao=A&f.valor__gte=10');
    expect(paramsParaQuery({ pagina: 1, busca: '', ordenar: '', filtros: {} }).toString()).toBe('pagina=1');
  });

  it('exportação sem paginação e com as colunas visíveis', () => {
    expect(paramsParaExportacao(base, ['descricao', 'valor']).toString()).toBe(
      'busca=abc&ordenar=-valor&f.situacao=A&f.valor__gte=10&colunas=descricao%2Cvalor',
    );
  });

  it('comQuery respeita uma query existente', () => {
    expect(comQuery('/x/', new URLSearchParams('a=1'))).toBe('/x/?a=1');
    expect(comQuery('/x/?t=1', new URLSearchParams('a=1'))).toBe('/x/?t=1&a=1');
    expect(comQuery('/x/', new URLSearchParams())).toBe('/x/');
  });

  it('fontePadrao: GET com a query e erro do servidor', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ linhas: [], total: 0, pagina: 1, total_paginas: 1, ordenar: '' })),
    );
    await fontePadrao.buscar('/api/exibicoes/x/dados/', base, new AbortController().signal);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/exibicoes/x/dados/?pagina=2&busca=abc&ordenar=-valor&f.situacao=A&f.valor__gte=10');

    fetch.mockResolvedValueOnce(new Response(JSON.stringify({ erro: 'Filtro inválido.' }), { status: 400 }));
    await expect(fontePadrao.buscar('/d/', base, new AbortController().signal)).rejects.toThrow('Filtro inválido.');
  });
});
