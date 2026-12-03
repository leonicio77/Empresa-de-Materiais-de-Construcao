import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigApi } from '../api';
import { ProvedorPaginas } from '../contexto';
import { atualizar } from '../fila/armazenamento';
import { descartar, enfileirar, listar } from '../fila/fila';
import { Pendencias } from './Pendencias';

const api: ConfigApi = {
  urls: { dados: '/d/0/', acao: '/a/0/', csrf: '/api/paginas/csrf/', eu: '/api/paginas/eu/' },
  csrfToken: '',
  getAuthHeaders: () => ({}),
};

const item = (chave: string, nome: string) => ({
  chave, url: '/api/formularios/f/submit/', csrfUrl: '/api/paginas/csrf/', dados: { nome: 'Ana' },
  formulario: { slug: 'f', nome }, pagina: { url: '/app/cadastro/', titulo: 'Cadastro' },
});

function renderizar() {
  return render(
    <ProvedorPaginas api={api} pagina={{ url: '/app/inicio/', titulo: 'Início' }}>
      <Pendencias />
    </ProvedorPaginas>,
  );
}

beforeEach(async () => {
  for (const i of await listar()) await descartar(i.chave);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('<Pendencias>', () => {
  it('não aparece sem itens na fila', async () => {
    renderizar();
    await act(async () => {});
    expect(screen.queryByRole('button', { name: /Envios pendentes/ })).toBeNull();
  });

  it('mostra o contador e marca quando há itens com problema', async () => {
    await enfileirar(item('a', 'Produto'));
    renderizar();
    const botao = await screen.findByRole('button', { name: 'Envios pendentes: 1' });
    expect(botao.dataset.problema).toBe('false');

    await act(async () => { await atualizar('a', { estado: 'erro_validacao', erros: { nome: ['x'] } }); });
    await waitFor(() => expect(botao.dataset.problema).toBe('true'));
  });

  it('lista os itens, oferece Corrigir e descarta com confirmação', async () => {
    await enfileirar(item('a', 'Produto'));
    await atualizar('a', { estado: 'erro_validacao', mensagem: 'Verifique os campos destacados.' });
    renderizar();

    fireEvent.click(await screen.findByRole('button', { name: /Envios pendentes/ }));
    const painel = await screen.findByRole('dialog', { name: 'Envios pendentes' });
    expect(await screen.findByText('Produto')).toBeTruthy();
    expect(painel.textContent).toContain('Dados com erro');
    expect(screen.getByRole('link', { name: 'Corrigir' }).getAttribute('href')).toBe('/app/cadastro/?corrigir=a');

    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.getByText('Descartar? Os dados serão perdidos.')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sim, descartar' })); });

    await waitFor(async () => expect(await listar()).toEqual([]));
    expect(await screen.findByText('Nenhum envio pendente.')).toBeTruthy();
  });

  it('Tentar agora esvazia a fila ignorando a espera', async () => {
    await enfileirar(item('a', 'Produto'));
    await atualizar('a', { proximaTentativa: Date.now() + 60_000 });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) =>
      new Response(JSON.stringify(init?.method === 'POST' ? { id: 1 } : { csrf: 'tok' }), { status: init?.method === 'POST' ? 201 : 200 }),
    );
    renderizar();

    fireEvent.click(await screen.findByRole('button', { name: /Envios pendentes/ }));
    const tentar = await screen.findByRole('button', { name: /Tentar agora/ });
    await act(async () => { fireEvent.click(tentar); });

    await waitFor(async () => expect(await listar()).toEqual([]));
  });

  it('Esc fecha o painel e devolve o foco ao botão', async () => {
    await enfileirar(item('a', 'Produto'));
    renderizar();
    const botao = await screen.findByRole('button', { name: /Envios pendentes/ });
    fireEvent.click(botao);

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(botao));
  });
});
