import { describe, expect, it } from 'vitest';
import { achatarErros, type FieldErrors } from './SubmitError';

describe('achatarErros', () => {
  it('converte o 400 do DRF em caminhos do formulário', () => {
    expect(
      achatarErros(
        { cliente: ['Obrigatório.'], itens: [{}, { quantidade: ['Inválida.', 'Muito alta.'] }], notas: ['Mínimo de 1 item(ns).'] },
        new Set(['itens', 'notas']),
      ),
    ).toEqual([
      { caminho: 'cliente', mensagem: 'Obrigatório.' },
      { caminho: 'itens.1.quantidade', mensagem: 'Inválida. Muito alta.' },
      { caminho: 'notas.root', mensagem: 'Mínimo de 1 item(ns).' },
    ]);
  });

  it('numa lista mista, strings vão para o bloco e só objetos viram linhas', () => {
    expect(
      achatarErros({ itens: ['Máximo de 2 item(ns).', {}, { descricao: ['Inválida.'] }] } as unknown as FieldErrors, new Set(['itens'])),
    ).toEqual([
      { caminho: 'itens.2.descricao', mensagem: 'Inválida.' },
      { caminho: 'itens.root', mensagem: 'Máximo de 2 item(ns).' },
    ]);
  });

  it('não gera entradas com mensagem vazia', () => {
    expect(achatarErros({ itens: [], cliente: [], outro: '' }, new Set(['itens']))).toEqual([]);
  });
});
