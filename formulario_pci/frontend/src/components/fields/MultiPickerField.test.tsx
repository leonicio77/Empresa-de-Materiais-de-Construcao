import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MultiPickerField } from './MultiPickerField';
import { BuscarOpcoesContext } from './opcoes';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { BuscarOpcoes, FieldSchema } from '../../types/schema';

const campo: FieldSchema = {
  name: 'grupos',
  type: 'multi',
  label: 'Grupos',
  required: false,
  options: null,
  fk: { endpoint: '/api/formularios/usuario/opcoes/grupos/', labelField: 'label' },
  config: {},
};

const GRUPOS = [
  { label: 'Almoxarifado', value: 1 },
  { label: 'Compras', value: 2 },
  { label: 'Diretoria', value: 3 },
];

function renderizar(buscar: BuscarOpcoes) {
  return renderWithForm(() => (
    <BuscarOpcoesContext.Provider value={buscar}>
      <MultiPickerField field={campo} />
    </BuscarOpcoesContext.Provider>
  ));
}

describe('MultiPickerField', () => {
  it('lista completa vira checkboxes', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderizar(vi.fn<BuscarOpcoes>().mockResolvedValue({ opcoes: GRUPOS, completo: true }));

    expect(await screen.findByRole('group', { name: 'Grupos' })).toBeInTheDocument();
    await user.click(screen.getByLabelText('Almoxarifado'));
    await user.click(screen.getByLabelText('Diretoria'));

    expect(getMethods().getValues('grupos')).toEqual(['1', '3']);
  });

  it('lista grande vira autocomplete com os escolhidos removíveis', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderizar(vi.fn<BuscarOpcoes>().mockResolvedValue({ opcoes: GRUPOS, completo: false }));

    await waitFor(() => expect(screen.queryByText(/carregando/i)).not.toBeInTheDocument());
    await user.click(screen.getByRole('combobox', { name: 'Grupos' }));
    await user.click(await screen.findByRole('option', { name: 'Compras' }));
    await user.click(await screen.findByRole('option', { name: 'Diretoria' }));

    expect(getMethods().getValues('grupos')).toEqual(['2', '3']);
    await user.click(screen.getByRole('button', { name: 'Remover Compras' }));
    expect(getMethods().getValues('grupos')).toEqual(['3']);
  });
});
