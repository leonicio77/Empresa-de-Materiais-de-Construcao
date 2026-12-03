import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigApi } from '../api';
import { ProvedorNotificacoes } from '../componentes/Notificacoes';
import { ProvedorPaginas } from '../contexto';
import type { ContextoExtensao } from '../hospedeira';
import type { BlocoDoTipo } from '../tipos';
import { Extensao, SEM_EXTENSAO } from './Extensao';

const api: ConfigApi = {
  urls: { dados: '/d/0/', acao: '/a/0/', csrf: '/c/', eu: '/eu/' },
  csrfToken: 'tok',
  getAuthHeaders: () => ({ Authorization: 'Bearer x' }),
};

function bloco(config: BlocoDoTipo<'extensao'>['config']): BlocoDoTipo<'extensao'> {
  return { id: 9, tipo: 'extensao', titulo: '', subtitulo: '', css_classes: '', dinamico: false, config, acoes: [] };
}

function renderizar(b: BlocoDoTipo<'extensao'>) {
  return render(
    <ProvedorPaginas api={api} pagina={{ url: '/app/x/', titulo: 'X' }}>
      <ProvedorNotificacoes>
        <Extensao bloco={b} />
      </ProvedorNotificacoes>
    </ProvedorPaginas>,
  );
}

afterEach(() => {
  cleanup();
  delete window.PaginasPCI;
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('bloco extensao', () => {
  it('sem a extensão registrada mostra o aviso', () => {
    renderizar(bloco({ nome: 'gp-qr' }));
    expect(screen.getByRole('alert').textContent).toContain(SEM_EXTENSAO);
  });

  it('chama a extensão com o contêiner e o contexto, e limpa ao sair', () => {
    window.history.replaceState(null, '', '/app/x/?id=42');
    const limpar = vi.fn();
    const desenhar = vi.fn((elemento: HTMLElement, _contexto: ContextoExtensao) => {
      elemento.textContent = 'QR aqui';
      return limpar;
    });
    window.PaginasPCI = { blocos: { 'gp-qr': desenhar } };

    const { unmount } = renderizar(bloco({ nome: 'gp-qr', opcoes: { modo: 'a' } }));
    expect(screen.getByText('QR aqui')).toBeTruthy();
    expect(desenhar).toHaveBeenCalledTimes(1);
    const contexto = desenhar.mock.calls[0]![1];
    expect(contexto.id).toBe('42');
    expect(contexto.opcoes).toEqual({ modo: 'a' });
    expect(contexto.getAuthHeaders()).toEqual({ Authorization: 'Bearer x' });
    expect(typeof contexto.notificar).toBe('function');

    unmount();
    expect(limpar).toHaveBeenCalledTimes(1);
  });

  it('erro na extensão não derruba a página', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    window.PaginasPCI = { blocos: { quebra: () => { throw new Error('x'); } } };
    renderizar(bloco({ nome: 'quebra' }));
    expect(screen.getByText('Não foi possível mostrar este bloco.')).toBeTruthy();
  });
});
