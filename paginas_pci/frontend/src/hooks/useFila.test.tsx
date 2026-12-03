import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigApi } from '../api';
import { ProvedorPaginas } from '../contexto';
import { atualizar } from '../fila/armazenamento';
import { descartar, enfileirar, listar } from '../fila/fila';
import { useResumoFila, useSincronizarFila } from './useFila';

const api: ConfigApi = {
  urls: { dados: '/d/0/', acao: '/a/0/', csrf: '/api/paginas/csrf/', eu: '/api/paginas/eu/' },
  csrfToken: '',
  getAuthHeaders: () => ({ Authorization: 'Bearer t' }),
};

const envolver = ({ children }: { children: ReactNode }) => (
  <ProvedorPaginas api={api} pagina={{ url: '/app/p/', titulo: 'P' }}>{children}</ProvedorPaginas>
);

const item = (chave: string) => ({
  chave, url: '/api/formularios/f/submit/', csrfUrl: '/api/paginas/csrf/', dados: {},
  formulario: { slug: 'f', nome: 'F' }, pagina: { url: '/app/p/', titulo: 'P' },
});

function mockRede() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) =>
    new Response(JSON.stringify(init?.method === 'POST' ? { id: 1 } : { csrf: 'tok' }), { status: init?.method === 'POST' ? 201 : 200 }),
  );
}

beforeEach(async () => {
  for (const i of await listar()) await descartar(i.chave);
});
afterEach(() => vi.restoreAllMocks());

describe('useSincronizarFila', () => {
  it('ao montar, envia os pendentes mesmo em espera, com a auth da página', async () => {
    await enfileirar(item('a'));
    await atualizar('a', { proximaTentativa: Date.now() + 60_000 });
    const fetchMock = mockRede();

    renderHook(() => useSincronizarFila(), { wrapper: envolver });

    await waitFor(async () => expect(await listar()).toEqual([]));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect((post[1]!.headers as Record<string, string>).Authorization).toBe('Bearer t');
  });

  it('esvazia quando a conexão volta', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderHook(() => useSincronizarFila(), { wrapper: envolver });
    await enfileirar(item('a'));
    mockRede();

    online.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('online')); });

    await waitFor(async () => expect(await listar()).toEqual([]));
  });
});

describe('useResumoFila', () => {
  it('acompanha o total e os itens com problema', async () => {
    const { result } = renderHook(() => useResumoFila());
    await enfileirar(item('a'));
    await enfileirar(item('b'));
    await atualizar('b', { estado: 'erro_validacao' });

    await waitFor(() => expect(result.current).toEqual({ total: 2, comProblema: 1 }));
  });
});
