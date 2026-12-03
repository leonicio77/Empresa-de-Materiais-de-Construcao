import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { NestedSchema } from '../../types/schema';
import { InlineBlock } from './InlineBlock';
import { RemocoesContext } from './remocoes';

const itens: NestedSchema = {
  name: 'itens',
  label: 'Itens',
  min: 1,
  max: 2,
  fields: [{ name: 'descricao', type: 'text', label: 'Descrição', required: true, options: null, fk: null, config: {} }],
};

describe('InlineBlock', () => {
  it('adiciona e remove linhas dentro dos limites', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <InlineBlock bloco={itens} />, { defaultValues: { itens: [] } });

    const adicionar = screen.getByRole('button', { name: 'Adicionar em Itens' });
    await user.click(adicionar);
    expect(screen.getByRole('button', { name: 'Remover Itens 1' })).toBeDisabled(); // mínimo 1
    await user.click(adicionar);
    expect(adicionar).toBeDisabled(); // máximo 2
    expect(screen.getAllByLabelText('Descrição')).toHaveLength(2);

    await user.type(screen.getAllByLabelText('Descrição')[1]!, 'Caneta');
    expect(getMethods().getValues('itens.1.descricao')).toBe('Caneta');

    await user.click(screen.getByRole('button', { name: 'Remover Itens 1' }));
    expect(screen.getAllByLabelText('Descrição')).toHaveLength(1);
    expect(getMethods().getValues('itens')).toEqual([{ descricao: 'Caneta' }]);
  });

  it('avisa a remoção só de linhas que já existem (com id)', async () => {
    const user = userEvent.setup();
    const registrar = vi.fn();
    renderWithForm(
      () => (
        <RemocoesContext.Provider value={registrar}>
          <InlineBlock bloco={{ ...itens, min: 0, max: null }} />
        </RemocoesContext.Provider>
      ),
      { defaultValues: { itens: [{ id: 7, descricao: 'A' }] } },
    );

    await user.click(screen.getByRole('button', { name: 'Adicionar em Itens' }));
    await user.click(screen.getByRole('button', { name: 'Remover Itens 2' }));
    expect(registrar).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remover Itens 1' }));
    expect(registrar).toHaveBeenCalledWith('itens', 7);
  });

  it('mostra o erro do bloco', async () => {
    const { getMethods } = renderWithForm(() => <InlineBlock bloco={itens} />, { defaultValues: { itens: [] } });
    getMethods().setError('itens.root', { message: 'Mínimo de 1 item(ns).' });
    expect(await screen.findByText('Mínimo de 1 item(ns).')).toBeInTheDocument();
  });

  it('com fixas: true mostra as linhas existentes sem botões de adicionar ou remover', () => {
    const { container } = renderWithForm(
      () => <InlineBlock bloco={{ ...itens, fixas: true }} />,
      { defaultValues: { itens: [{ id: 1, descricao: 'Caderno' }, { id: 2, descricao: 'Lápis' }] } },
    );

    const campos = screen.getAllByLabelText('Descrição');
    expect(campos).toHaveLength(2);
    expect(campos[0]).toHaveValue('Caderno');
    expect(campos[1]).toHaveValue('Lápis');
    expect(screen.queryByRole('button', { name: /adicionar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /remover/i })).not.toBeInTheDocument();
    expect(container.querySelector('fieldset')).toHaveClass('pci-inline', 'pci-inline-fixo');
  });
});
