import { describe, expect, it } from 'vitest';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TextField } from './TextField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { FieldSchema } from '../../types/schema';

const field: FieldSchema = {
  name: 'nome',
  type: 'text',
  label: 'Nome',
  required: true,
  options: null,
  fk: null,
  config: {},
};

describe('TextField', () => {
  it('renders a labeled text input', () => {
    renderWithForm(() => <TextField field={field} />);
    expect(screen.getByLabelText('Nome')).toBeInTheDocument();
  });

  it('updates form state as the user types', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <TextField field={field} />);

    await user.type(screen.getByLabelText('Nome'), 'Maria');

    expect(getMethods().getValues('nome')).toBe('Maria');
  });

  it('mostra o erro de um campo de linha de inline (nome aninhado)', async () => {
    const campo = { name: 'itens.0.descricao', type: 'text', label: 'Descrição', required: false, options: null, fk: null, config: {} } as FieldSchema;
    const { getMethods } = renderWithForm(() => <TextField field={campo} />);
    act(() => getMethods().setError('itens.0.descricao', { message: 'Inválida.' }));
    expect(await screen.findByText('Inválida.')).toBeInTheDocument();
  });
});
