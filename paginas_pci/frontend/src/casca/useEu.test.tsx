import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigApi } from '../api';
import { ProvedorPaginas } from '../contexto';
import type { Eu } from '../tipos';
import { CHAVE_EU, useEu } from './useEu';

const api: ConfigApi = {
  urls: { dados: '/api/paginas/dados/0/', acao: '/api/paginas/acao/0/', csrf: '/api/paginas/csrf/', eu: '/api/paginas/eu/' },
  csrfToken: 'tok',
  getAuthHeaders: () => ({}),
};

const ana: Eu = { nome: 'Ana', superusuario: false, permissoes: ['app.view_x'], contexto: null, url_sair: '/sair/' };

function Mostrar({ ativo = true }: { ativo?: boolean }) {
  const eu = useEu(ativo);
  return <p>{eu ? eu.nome : 'ninguém'}</p>;
}

function renderizar(ativo = true) {
  return render(
    <ProvedorPaginas api={api} pagina={{ url: '/app/inicio/', titulo: 'Início' }}>
      <Mostrar ativo={ativo} />
    </ProvedorPaginas>,
  );
}

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

describe('useEu', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('busca na rede e guarda a cópia', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(ana));
    renderizar();
    await waitFor(() => expect(screen.getByText('Ana')).toBeTruthy());
    expect(JSON.parse(localStorage.getItem(CHAVE_EU) ?? '{}').nome).toBe('Ana');
  });

  it('sem rede usa a cópia salva', async () => {
    localStorage.setItem(CHAVE_EU, JSON.stringify({ ...ana, nome: 'Ana (salva)' }));
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('sem rede'));
    renderizar();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.getByText('Ana (salva)')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(CHAVE_EU) ?? '{}').nome).toBe('Ana (salva)');
  });

  it('mostra a cópia primeiro e a rede troca depois', async () => {
    localStorage.setItem(CHAVE_EU, JSON.stringify({ ...ana, nome: 'Ana (salva)' }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(ana));
    renderizar();
    expect(screen.getByText('Ana (salva)')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Ana')).toBeTruthy());
  });

  it('erro 500 mantém a cópia', async () => {
    localStorage.setItem(CHAVE_EU, JSON.stringify({ ...ana, nome: 'Ana (salva)' }));
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ erro: 'x' }, 500));
    renderizar();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.getByText('Ana (salva)')).toBeTruthy();
    expect(localStorage.getItem(CHAVE_EU)).not.toBeNull();
  });

  it('cópia inválida é descartada e apagada', async () => {
    localStorage.setItem(CHAVE_EU, '{}');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('sem rede'));
    renderizar();
    await act(async () => {});
    expect(screen.getByText('ninguém')).toBeTruthy();
    expect(localStorage.getItem(CHAVE_EU)).toBeNull();
  });

  it('resposta 200 inválida mantém a cópia válida', async () => {
    localStorage.setItem(CHAVE_EU, JSON.stringify(ana));
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({}));
    renderizar();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.getByText('Ana')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(CHAVE_EU) ?? '{}').nome).toBe('Ana');
  });

  it('401 apaga a cópia', async () => {
    localStorage.setItem(CHAVE_EU, JSON.stringify(ana));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ erro: 'x' }, 401));
    renderizar();
    await waitFor(() => expect(screen.getByText('ninguém')).toBeTruthy());
    expect(localStorage.getItem(CHAVE_EU)).toBeNull();
  });

  it('inativo não chama a API', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    renderizar(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText('ninguém')).toBeTruthy();
  });
});
