import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { Folha } from './Folha';
import { navegacao } from './navegar';

function estadoDeFolha(): boolean {
  return (history.state as { pciFolha?: boolean } | null)?.pciFolha === true;
}

function Exemplo() {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAberta(true)}>Abrir</button>
      <Folha aberta={aberta} aoFechar={() => setAberta(false)} titulo="Registrar">
        <a href="/pesagem/">Pesagem</a>
        <a href="/manual/" target="_blank" rel="noopener noreferrer">Manual</a>
      </Folha>
    </>
  );
}

function abrir() {
  render(<Exemplo />);
  const botao = screen.getByRole('button', { name: 'Abrir' });
  botao.focus();
  fireEvent.click(botao);
  return botao;
}

describe('Folha', () => {
  let substituir: MockInstance<typeof navegacao.substituir>;

  beforeEach(() => {
    substituir = vi.spyOn(navegacao, 'substituir').mockImplementation(() => {});
  });

  afterEach(async () => {
    cleanup();
    vi.restoreAllMocks();
    // O history.back() do fechamento é assíncrono no jsdom: espera ele assentar e,
    // se ainda sobrar entrada de folha (voltar simulado), limpa para o próximo teste.
    await new Promise((resolver) => setTimeout(resolver, 0));
    if (estadoDeFolha()) history.replaceState(null, '');
    document.body.style.overflow = '';
  });

  it('abre como diálogo com título', () => {
    abrir();
    const dialogo = screen.getByRole('dialog', { name: 'Registrar' });
    expect(dialogo.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByRole('link', { name: 'Pesagem' })).toBeTruthy();
  });

  it('fecha com Esc e devolve o foco', () => {
    const botao = abrir();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(botao);
  });

  it('fecha no véu, mas não no clique dentro', () => {
    abrir();
    fireEvent.click(screen.getByRole('dialog'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('dialog').parentElement!);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('fecha no voltar do navegador', () => {
    abrir();
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('fecha pelo botão', () => {
    abrir();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  describe('histórico', () => {
    it('empilha uma entrada ao abrir e a consome ao fechar por Esc', async () => {
      const empilhar = vi.spyOn(history, 'pushState');
      abrir();
      expect(estadoDeFolha()).toBe(true);
      expect(empilhar).toHaveBeenCalledTimes(1);
      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(estadoDeFolha()).toBe(false));
    });

    it('link que navega na mesma aba substitui a entrada da folha', () => {
      abrir();
      const link = screen.getByRole<HTMLAnchorElement>('link', { name: 'Pesagem' });
      const seguiuOPadrao = fireEvent.click(link);
      expect(seguiuOPadrao).toBe(false);
      expect(substituir).toHaveBeenCalledTimes(1);
      expect(substituir).toHaveBeenCalledWith(link.href);
    });

    it('clique em elemento dentro do link também substitui', () => {
      render(
        <Folha aberta aoFechar={() => {}} titulo="Registrar">
          <a href="/pesagem/"><span>Pesagem</span></a>
        </Folha>,
      );
      fireEvent.click(screen.getByText('Pesagem'));
      expect(substituir).toHaveBeenCalledWith(`${window.location.origin}/pesagem/`);
    });

    it('link que abre em outra aba segue o padrão do navegador', () => {
      abrir();
      fireEvent.click(screen.getByRole('link', { name: 'Manual' }));
      expect(substituir).not.toHaveBeenCalled();
    });

    it('clique com ctrl, meta, shift, alt ou botão do meio não substitui', () => {
      abrir();
      const link = screen.getByRole('link', { name: 'Pesagem' });
      fireEvent.click(link, { ctrlKey: true });
      fireEvent.click(link, { metaKey: true });
      fireEvent.click(link, { shiftKey: true });
      fireEvent.click(link, { altKey: true });
      fireEvent.click(link, { button: 1 });
      expect(substituir).not.toHaveBeenCalled();
    });

    it('link com download não substitui', () => {
      render(
        <Folha aberta aoFechar={() => {}} titulo="Registrar">
          <a href="/relatorio.csv" download>Baixar</a>
        </Folha>,
      );
      fireEvent.click(screen.getByRole('link', { name: 'Baixar' }));
      expect(substituir).not.toHaveBeenCalled();
    });
  });

  describe('foco', () => {
    it('Tab com o foco no painel vai para o primeiro focável', () => {
      abrir();
      const dialogo = screen.getByRole('dialog');
      expect(document.activeElement).toBe(dialogo);
      fireEvent.keyDown(dialogo, { key: 'Tab' });
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fechar' }));
    });

    it('Shift+Tab com o foco no painel vai para o último focável', () => {
      abrir();
      const dialogo = screen.getByRole('dialog');
      fireEvent.keyDown(dialogo, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Manual' }));
    });

    it('Tab no último volta ao primeiro e Shift+Tab no primeiro vai ao último', () => {
      abrir();
      const primeiro = screen.getByRole('button', { name: 'Fechar' });
      const ultimo = screen.getByRole('link', { name: 'Manual' });
      ultimo.focus();
      fireEvent.keyDown(ultimo, { key: 'Tab' });
      expect(document.activeElement).toBe(primeiro);
      fireEvent.keyDown(primeiro, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(ultimo);
    });

    it('Tab com o foco fora do painel traz o foco para dentro', () => {
      const botao = abrir();
      botao.focus();
      fireEvent.keyDown(botao, { key: 'Tab' });
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fechar' }));
    });

    it('Tab no meio segue o padrão do navegador', () => {
      abrir();
      const meio = screen.getByRole('link', { name: 'Pesagem' });
      meio.focus();
      expect(fireEvent.keyDown(meio, { key: 'Tab' })).toBe(true);
      expect(document.activeElement).toBe(meio);
    });
  });

  describe('rolagem do fundo', () => {
    it('trava ao abrir e restaura o valor anterior ao fechar', () => {
      document.body.style.overflow = 'scroll';
      abrir();
      expect(document.body.style.overflow).toBe('hidden');
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(document.body.style.overflow).toBe('scroll');
    });
  });
});
