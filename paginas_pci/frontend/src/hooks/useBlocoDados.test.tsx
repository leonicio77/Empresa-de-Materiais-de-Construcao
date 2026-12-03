import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigApi } from '../api';
import { ProvedorPaginas } from '../contexto';
import { useBlocoDados } from './useBlocoDados';

const api: ConfigApi = {
  urls: { dados: '/api/paginas/dados/0/', acao: '/api/paginas/acao/0/', csrf: '/api/paginas/csrf/', eu: '/api/paginas/eu/' },
  csrfToken: '',
  getAuthHeaders: () => ({}),
};

const envolver = ({ children }: { children: ReactNode }) => (
  <ProvedorPaginas api={api} pagina={{ url: '/app/p/', titulo: 'P' }}>{children}</ProvedorPaginas>
);

function respostaJson(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
}

function salvar(dados: unknown, ts = 1000) {
  localStorage.setItem('pci_bloco_5_', JSON.stringify({ ts, dados }));
}

/** fetch que só responde quando `responder` é chamado. */
function fetchPendurado() {
  let responder: (r: Response) => void = () => {};
  const mock = vi.spyOn(globalThis, 'fetch').mockImplementation(
    () => new Promise<Response>((resolve) => { responder = resolve; }),
  );
  return { mock, responder: (r: Response) => responder(r) };
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useBlocoDados', () => {
  it('mostra o cache antes da rede e troca pela resposta', async () => {
    salvar({ valor: 1 });
    const rede = fetchPendurado();

    const { result } = renderHook(() => useBlocoDados<{ valor: number }>(5), { wrapper: envolver });

    expect(result.current).toEqual({ status: 'ok', dados: { valor: 1 }, salvoEm: 1000, atualizando: true });
    await act(async () => { rede.responder(respostaJson({ valor: 2 })); });
    await waitFor(() => expect(result.current).toEqual({ status: 'ok', dados: { valor: 2 }, atualizando: false }));
  });

  it('sem rede mantém o cache e para de "atualizar"', async () => {
    salvar({ valor: 1 });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const { result } = renderHook(() => useBlocoDados<{ valor: number }>(5), { wrapper: envolver });

    await waitFor(() => expect(result.current).toEqual({ status: 'ok', dados: { valor: 1 }, salvoEm: 1000, atualizando: false }));
  });

  it('rede lenta: depois de 10 s avisa, mas a resposta tardia ainda atualiza', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    salvar({ valor: 1 });
    const rede = fetchPendurado();

    const { result } = renderHook(() => useBlocoDados<{ valor: number }>(5), { wrapper: envolver });
    await act(async () => { vi.advanceTimersByTime(10_000); });

    expect(result.current).toMatchObject({ dados: { valor: 1 }, atualizando: false });
    await act(async () => { rede.responder(respostaJson({ valor: 3 })); });
    await waitFor(() => expect(result.current).toEqual({ status: 'ok', dados: { valor: 3 }, atualizando: false }));
  });

  it('offline e sem cache: erro sem tentar a rede', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    const { result } = renderHook(() => useBlocoDados(5), { wrapper: envolver });

    await waitFor(() => expect(result.current).toEqual({ status: 'erro', mensagem: 'Sem conexão e sem dados salvos para este bloco.' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('erro do servidor aparece mesmo com cache', async () => {
    salvar({ valor: 1 });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(respostaJson({ erro: 'Sem permissão' }, 403));

    const { result } = renderHook(() => useBlocoDados(5), { wrapper: envolver });

    await waitFor(() => expect(result.current).toEqual({ status: 'erro', mensagem: 'Sem permissão' }));
  });

  it('busca de novo quando a conexão volta', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(respostaJson({ valor: 1 }));
    renderHook(() => useBlocoDados(5), { wrapper: envolver });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    act(() => { window.dispatchEvent(new Event('online')); });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
