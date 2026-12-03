import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AvisoCache, formatarIdade } from './ui';

const MIN = 60_000;
const agora = new Date(2026, 8, 29, 15, 0).getTime();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('formatarIdade', () => {
  it.each([
    [30_000, 'agora há pouco'],
    [5 * MIN, 'há 5 min'],
    [2 * 60 * MIN, 'há 2 h'],
  ])('%i ms atrás → %s', (atras, texto) => {
    expect(formatarIdade(agora - atras, agora)).toBe(texto);
  });

  it('mais de um dia mostra a data', () => {
    expect(formatarIdade(new Date(2026, 8, 27, 9, 5).getTime(), agora)).toBe('em 27/09/2026, 09:05');
  });
});

describe('<AvisoCache>', () => {
  it('não aparece enquanto atualiza um cache recente', () => {
    vi.spyOn(Date, 'now').mockReturnValue(agora);
    const { container } = render(<AvisoCache salvoEm={agora - 2 * MIN} atualizando />);
    expect(container.textContent).toBe('');
  });

  it('com cache antigo, avisa que está atualizando', () => {
    vi.spyOn(Date, 'now').mockReturnValue(agora);
    render(<AvisoCache salvoEm={agora - 2 * 60 * MIN} atualizando />);
    expect(screen.getByText('Dados salvos há 2 h — atualizando…')).toBeTruthy();
  });

  it('sem conexão, diz de quando são os dados', () => {
    vi.spyOn(Date, 'now').mockReturnValue(agora);
    render(<AvisoCache salvoEm={agora - 2 * MIN} atualizando={false} />);
    expect(screen.getByText('Sem conexão — exibindo dados salvos há 2 min.')).toBeTruthy();
  });
});
