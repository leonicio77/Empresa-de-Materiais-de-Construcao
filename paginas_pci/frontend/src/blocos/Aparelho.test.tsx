import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigApi } from '../api';
import { ProvedorNotificacoes } from '../componentes/Notificacoes';
import { ProvedorPaginas } from '../contexto';
import type { BlocoDoTipo } from '../tipos';
import { Aparelho } from './Aparelho';

const api: ConfigApi = {
  urls: { dados: '/d/0/', acao: '/a/0/', csrf: '/c/', eu: '/eu/', preparar: '/api/paginas/preparar/' },
  csrfToken: 'tok',
  getAuthHeaders: () => ({}),
};

const bloco: BlocoDoTipo<'aparelho'> = {
  id: 3, tipo: 'aparelho', titulo: '', subtitulo: '', css_classes: '', dinamico: false, config: {}, acoes: [],
};

const EU = { nome: 'Ana Souza', permissoes: [], superusuario: false, contexto: null, url_sair: '/sair/' };
const SCOPE = 'http://localhost:3000/';
const postMessage = vi.fn();

function cacheCom(indice: string[] | null, salvas: string[]) {
  const match = vi.fn(async (pedido: string) => {
    const url = new URL(pedido, SCOPE);
    if (url.href === `${SCOPE}paginas-pci-indice-do-usuario`) return indice ? new Response(JSON.stringify(indice)) : undefined;
    return salvas.includes(url.pathname) ? new Response('ok') : undefined;
  });
  vi.stubGlobal('caches', { match });
}

function renderizar() {
  return render(
    <ProvedorPaginas api={api} pagina={{ url: '/app/aparelho/', titulo: 'Aparelho' }}>
      <ProvedorNotificacoes>
        <Aparelho bloco={bloco} />
      </ProvedorNotificacoes>
    </ProvedorPaginas>,
  );
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('pci_eu_dados', JSON.stringify(EU));
  localStorage.setItem('pci_preparo_estado', JSON.stringify({ ts: new Date(2026, 10, 30, 9, 5).getTime(), total: 4, guardados: 4 }));
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ scope: SCOPE }), controller: { postMessage } },
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    new Response(JSON.stringify(String(url) === '/eu/' ? EU : { opcoes: [] })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  postMessage.mockReset();
});

describe('bloco aparelho', () => {
  it('mostra o usuário, o preparo e as páginas salvas e faltando', async () => {
    cacheCom(['/app/painel/', '/app/estoque/', '/app/aparelho/'], ['/app/painel/', '/app/aparelho/']);
    renderizar();
    expect(screen.getByText(/Ana Souza/)).toBeTruthy();
    expect(screen.getByText(/30\/11\/2026/)).toBeTruthy();
    expect(await screen.findByText(/2 de 3 páginas/)).toBeTruthy();
    expect(screen.getByText('/app/estoque/')).toBeTruthy();
  });

  it('sem índice do usuário: avisa que ainda não foi preparado', async () => {
    cacheCom(null, []);
    localStorage.removeItem('pci_preparo_estado');
    renderizar();
    expect(await screen.findByText(/ainda não foram salvas/i)).toBeTruthy();
    expect(screen.getByText(/ainda não foi preparado/i)).toBeTruthy();
  });

  it('"Preparar agora" refaz o preparo mesmo recente e pede o pré-cache ao SW', async () => {
    cacheCom(['/app/painel/'], ['/app/painel/']);
    renderizar();
    fireEvent.click(await screen.findByRole('button', { name: /preparar agora/i }));
    await waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'PAGINAS_PCI_PRECACHE' }));
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/paginas/preparar/', expect.anything());
  });

  it('sem internet o botão fica desligado', async () => {
    cacheCom(['/app/painel/'], ['/app/painel/']);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderizar();
    expect(((await screen.findByRole('button', { name: /preparar agora/i })) as HTMLButtonElement).disabled).toBe(true);
  });
});
