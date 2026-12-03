import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigApi } from '../api';
import { ProvedorPaginas } from '../contexto';
import { ProvedorNotificacoes } from '../componentes/Notificacoes';
import type { Aplicacao, Eu, ItemMenuRaiz, Menus, ModoPagina, PaginaResumo } from '../tipos';
import { Casca } from './Casca';

const api: ConfigApi = {
  urls: { dados: '/api/paginas/dados/0/', acao: '/api/paginas/acao/0/', csrf: '/api/paginas/csrf/', eu: '/api/paginas/eu/' },
  csrfToken: 'tok',
  getAuthHeaders: () => ({}),
};

const aplicacao: Aplicacao = { slug: 'gp', nome: 'Gestão de Produtos', icone: 'bi-box', cor_primaria: '#2563eb', url_inicio: '/gp/painel/' };

function pagina(modo: ModoPagina = 'normal'): PaginaResumo {
  return { id: 1, slug: 'painel', titulo: 'Painel', descricao_barra_titulo: '', meta_description: '', icone: 'bi-house', url: '/gp/painel/', modo, publica: false };
}

function item(titulo: string, extra: Partial<ItemMenuRaiz> = {}): ItemMenuRaiz {
  return { titulo, icone: 'bi-circle', url: `/gp/${titulo.toLowerCase()}/`, externo: false, ativo: false, permissao: '', fixo_celular: false, sub_itens: [], ...extra };
}

function menus(registrar: ItemMenuRaiz[] = [item('Pesagem')]): Menus {
  return {
    principal: {
      titulo: 'Principal',
      itens: [item('Painel', { ativo: true }), item('Produtos'), item('Relatórios', { permissao: 'app.view_relatorio' })],
    },
    registrar: { titulo: 'Registrar', itens: registrar },
  };
}

const ana: Eu = {
  nome: 'Ana Souza',
  superusuario: false,
  permissoes: ['app.view_relatorio'],
  contexto: { rotulo: 'Almoxarifado', opcoes: [{ rotulo: 'Almoxarifado', url: '/gp/setor/1/', ativo: true }, { rotulo: 'Oficina', url: '/gp/setor/2/', ativo: false }] },
  url_sair: '/gp/logout/',
};

function estadoDeFolha(): boolean {
  return (history.state as { pciFolha?: boolean } | null)?.pciFolha === true;
}

function renderizar(m: Menus = menus(), modo: ModoPagina = 'normal') {
  return render(
    <ProvedorPaginas api={api} pagina={{ url: '/gp/painel/', titulo: 'Painel' }}>
      <ProvedorNotificacoes>
        <Casca aplicacao={aplicacao} pagina={pagina(modo)} menus={m}>
          <p>conteúdo</p>
        </Casca>
      </ProvedorNotificacoes>
    </ProvedorPaginas>,
  );
}

describe('Casca', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(ana), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
  });
  afterEach(async () => {
    cleanup();
    vi.restoreAllMocks();
    // O history.back() das folhas é assíncrono no jsdom: espera assentar e limpa o que sobrar.
    await new Promise((resolver) => setTimeout(resolver, 0));
    if (estadoDeFolha()) history.replaceState(null, '');
  });

  it('mostra título, atalhos e conteúdo', () => {
    renderizar();
    expect(within(screen.getByRole('banner')).getByText('Painel')).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toContain('Painel');
    expect(screen.getByText('conteúdo')).toBeTruthy();
  });

  it('item com permissão aparece quando os dados do usuário chegam', async () => {
    renderizar();
    expect(screen.queryByRole('link', { name: /Relatórios/ })).toBeNull();
    await waitFor(() => expect(screen.getByRole('link', { name: /Relatórios/ })).toBeTruthy());
  });

  it('Registrar abre a lista de registros', () => {
    renderizar();
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
    expect(screen.getByRole('dialog', { name: 'Registrar' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Pesagem/ })).toBeTruthy();
  });

  it('sem registros não há botão Registrar', () => {
    renderizar(menus([]));
    expect(screen.queryByRole('button', { name: 'Registrar' })).toBeNull();
  });

  it('Mais mostra o menu e a conta com Sair', async () => {
    renderizar();
    await waitFor(() => expect(screen.getByRole('button', { name: /Almoxarifado/ })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Mais' }));
    const dialogo = screen.getByRole('dialog', { name: 'Menu' });
    expect(dialogo.textContent).toContain('Ana Souza');
    expect(screen.getByRole('link', { name: /Sair/ }).getAttribute('href')).toBe('/gp/logout/');
  });

  it('seletor de contexto lista as opções', async () => {
    renderizar();
    fireEvent.click(await screen.findByRole('button', { name: /Almoxarifado/ }));
    expect(screen.getByRole('link', { name: /Oficina/ }).getAttribute('href')).toBe('/gp/setor/2/');
  });

  it('Trocar dentro de Mais troca o conteúdo da mesma folha, com uma entrada só no histórico', async () => {
    renderizar();
    await screen.findByRole('button', { name: /Almoxarifado/ });
    const empilhar = vi.spyOn(history, 'pushState');
    const voltar = vi.spyOn(history, 'back');
    fireEvent.click(screen.getByRole('button', { name: 'Mais' }));
    const dialogo = screen.getByRole('dialog', { name: 'Menu' });
    expect(empilhar).toHaveBeenCalledTimes(1);

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Trocar' }));
    expect(screen.getByRole('dialog', { name: 'Trocar' })).toBe(dialogo);
    expect(screen.getByRole('link', { name: /Oficina/ })).toBeTruthy();
    expect(estadoDeFolha()).toBe(true);
    expect(empilhar).toHaveBeenCalledTimes(1);
    expect(voltar).not.toHaveBeenCalled();

    // Nenhum voltar pendente fecha a folha depois.
    await new Promise((resolver) => setTimeout(resolver, 0));
    expect(screen.getByRole('dialog', { name: 'Trocar' })).toBeTruthy();
    expect(estadoDeFolha()).toBe(true);
  });

  describe('contexto sem opções', () => {
    beforeEach(() => {
      const semOpcoes: Eu = { ...ana, contexto: { rotulo: 'Almoxarifado', opcoes: [] } };
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(semOpcoes), { status: 200, headers: { 'Content-Type': 'application/json' } }),
      );
    });

    it('topo mostra o rótulo como texto, sem botão', async () => {
      renderizar();
      const rotulo = await screen.findByText('Almoxarifado');
      expect(rotulo.closest('button')).toBeNull();
      expect(screen.queryByRole('button', { name: /Almoxarifado/ })).toBeNull();
      expect(rotulo.closest('header')?.querySelector('[aria-haspopup]')).toBeNull();
    });

    it('Mais não mostra o rótulo nem Trocar', async () => {
      renderizar();
      await screen.findByText('Almoxarifado');
      fireEvent.click(screen.getByRole('button', { name: 'Mais' }));
      const dialogo = screen.getByRole('dialog', { name: 'Menu' });
      expect(dialogo.textContent).not.toContain('Almoxarifado');
      expect(within(dialogo).queryByRole('button', { name: 'Trocar' })).toBeNull();
    });
  });

  it('modo foco: seta de voltar e sem barra inferior', () => {
    renderizar(menus(), 'foco');
    expect(screen.getByRole('button', { name: 'Voltar' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Navegação principal' })).toBeNull();
  });

  it('modo impressão: só o conteúdo', () => {
    renderizar(menus(), 'impressao');
    expect(screen.queryByRole('banner')).toBeNull();
    expect(screen.getByText('conteúdo')).toBeTruthy();
  });

  it('modo impressão: não consulta a API do usuário', async () => {
    renderizar(menus(), 'impressao');
    await new Promise((resolver) => setTimeout(resolver, 0));
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('modo tela cheia: só o botão de voltar, sem título nem barra inferior', () => {
    renderizar(menus(), 'tela_cheia');
    const topo = screen.getByRole('banner');
    expect(within(topo).getByRole('button', { name: 'Voltar' })).toBeTruthy();
    expect(within(topo).queryByText('Painel')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Navegação principal' })).toBeNull();
    expect(screen.getByText('conteúdo')).toBeTruthy();
  });

  it('com Registrar: dois atalhos, Registrar no centro, um atalho e Mais', async () => {
    const m = menus();
    m.principal.itens.push(item('Estoque'), item('Setores'));
    renderizar(m);
    await screen.findByRole('link', { name: /Relatórios/ });
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect([...nav.children].map((e) => e.textContent)).toEqual(['Painel', 'Produtos', 'Registrar', 'Relatórios', 'Mais']);
  });

  const colunas = (nav: HTMLElement) => [...nav.children].map((e) => [e.textContent, (e as HTMLElement).style.getPropertyValue('--coluna')]);

  it.each([[0, ['Registrar', 'Mais']], [1, ['Painel', 'Registrar', 'Mais']], [2, ['Painel', 'Produtos', 'Registrar', 'Mais']]])(
    'com Registrar e %i atalhos: Registrar na coluna 3 e Mais na 5',
    async (n, textos) => {
      const m = menus();
      m.principal.itens = m.principal.itens.slice(0, n).map((i) => ({ ...i, fixo_celular: true }));
      renderizar(m);
      await screen.findByRole('button', { name: 'Registrar' });
      const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
      const mapa = Object.fromEntries(colunas(nav));
      expect(Object.keys(mapa)).toEqual(textos);
      expect(mapa['Registrar']).toBe('3');
      expect(mapa['Mais']).toBe('5');
      if (n >= 1) expect(mapa['Painel']).toBe('1');
      if (n >= 2) expect(mapa['Produtos']).toBe('2');
    },
  );

  it('com Registrar e 3 atalhos: o terceiro na coluna 4', async () => {
    const m = menus();
    m.principal.itens.push(item('Estoque'));
    renderizar(m);
    await screen.findByRole('link', { name: /Relatórios/ });
    const mapa = Object.fromEntries(colunas(screen.getByRole('navigation', { name: 'Navegação principal' })));
    expect(mapa['Relatórios']).toBe('4');
    expect(mapa['Mais']).toBe('5');
  });

  it('sem Registrar: atalhos nas colunas 1 a 4 e Mais na 5', async () => {
    const m = menus([]);
    m.principal.itens.push(item('Estoque'), item('Setores'));
    renderizar(m);
    await screen.findByRole('link', { name: /Relatórios/ });
    const cols = colunas(screen.getByRole('navigation', { name: 'Navegação principal' }));
    expect(cols.map(([, c]) => c)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('sem Registrar: até quatro atalhos e Mais', async () => {
    const m = menus([]);
    m.principal.itens.push(item('Estoque'), item('Setores'));
    renderizar(m);
    await screen.findByRole('link', { name: /Relatórios/ });
    const nav = screen.getByRole('navigation', { name: 'Navegação principal' });
    expect([...nav.children].map((e) => e.textContent)).toEqual(['Painel', 'Produtos', 'Relatórios', 'Estoque', 'Mais']);
  });

  it('atalhos com a mesma URL não geram chave repetida', () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {});
    const m = menus([]);
    m.principal.itens = [item('Painel', { url: '/gp/x/' }), item('Produtos', { url: '/gp/x/' }), item('Estoque', { url: '/gp/x/' })];
    renderizar(m);
    expect(erro).not.toHaveBeenCalled();
  });
});

describe('Casca: portão de permissão da página', () => {
  const restrita = (permissao: string, modo: ModoPagina = 'normal'): PaginaResumo => ({ ...pagina(modo), permissao });

  function renderizarRestrita(permissao: string, modo: ModoPagina = 'normal') {
    return render(
      <ProvedorPaginas api={api} pagina={{ url: '/gp/painel/', titulo: 'Painel' }}>
        <ProvedorNotificacoes>
          <Casca aplicacao={aplicacao} pagina={restrita(permissao, modo)} menus={menus()} offlineDias={7}>
            <p>conteúdo</p>
          </Casca>
        </ProvedorNotificacoes>
      </ProvedorPaginas>,
    );
  }

  function salvarEu(eu: Eu, salvoEm = Date.now()) {
    localStorage.setItem('pci_eu_dados', JSON.stringify(eu));
    localStorage.setItem('pci_eu_salvo_em', String(salvoEm));
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('offline com a cópia do usuário que permite: mostra na hora', async () => {
    salvarEu(ana);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('sem rede'));
    renderizarRestrita('app.view_relatorio');
    expect(screen.getByText('conteúdo')).toBeTruthy();
  });

  it('offline sem cópia: pede internet e não monta o conteúdo', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('sem rede'));
    renderizarRestrita('app.view_relatorio');
    await waitFor(() => expect(screen.getByText(/precisa de internet/)).toBeTruthy());
    expect(screen.queryByText('conteúdo')).toBeNull();
  });

  it('offline com a cópia de quem não pode: sem acesso', async () => {
    salvarEu({ ...ana, permissoes: [] });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('sem rede'));
    renderizarRestrita('app.view_relatorio');
    await waitFor(() => expect(screen.getByText('Você não tem acesso a esta página.')).toBeTruthy());
    expect(screen.queryByText('conteúdo')).toBeNull();
  });

  it('cópia vencida e sem rede: pede para conferir com internet', async () => {
    salvarEu(ana, Date.now() - 8 * 24 * 60 * 60 * 1000);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('sem rede'));
    renderizarRestrita('app.view_relatorio');
    await waitFor(() => expect(screen.getByText(/não confere suas permissões/)).toBeTruthy());
  });

  it('sem cópia e com rede: espera o /eu/ e libera', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(ana), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    renderizarRestrita('app.view_relatorio');
    expect(screen.queryByText('conteúdo')).toBeNull();
    await waitFor(() => expect(screen.getByText('conteúdo')).toBeTruthy());
  });

  it('impressão também passa pelo portão', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('sem rede'));
    renderizarRestrita('app.view_relatorio', 'impressao');
    await waitFor(() => expect(screen.getByText(/precisa de internet/)).toBeTruthy());
    expect(screen.queryByText('conteúdo')).toBeNull();
  });
});
