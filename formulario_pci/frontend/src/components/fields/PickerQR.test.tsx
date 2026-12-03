import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { abrirLeitorQRCode } from '@pci/leitor-qrcode';
import { PickerField } from './PickerField';
import { BuscarOpcoesContext } from './opcoes';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { BuscarOpcoes, FieldOption, FieldSchema } from '../../types/schema';

vi.mock('@pci/leitor-qrcode', () => ({ abrirLeitorQRCode: vi.fn() }));
const abrirLeitor = vi.mocked(abrirLeitorQRCode);

const campo: FieldSchema = {
  name: 'produto', type: 'picker', label: 'Produto', required: true, options: null,
  fk: { endpoint: '/opcoes/produto/', labelField: 'label' }, config: { qrcode: true },
};

const PRODUTOS: FieldOption[] = [
  { label: 'Alface crespa', value: 1 },
  { label: 'Alface roxa', value: 2 },
  { label: 'Tomate', value: 3 },
];

/** completo = lista inteira na primeira página (select); senão autocomplete. */
function buscador(completo: boolean): BuscarOpcoes {
  return vi.fn(async (_campo, filtro) => {
    const busca = (filtro.busca ?? '').toLowerCase();
    const ids = filtro.ids?.map(String);
    const opcoes = PRODUTOS.filter((p) => (ids ? ids.includes(String(p.value)) : p.label.toLowerCase().includes(busca)));
    return { opcoes, completo };
  });
}

function renderizar(completo: boolean, field: FieldSchema = campo) {
  return renderWithForm(() => (
    <BuscarOpcoesContext.Provider value={buscador(completo)}>
      <PickerField field={field} />
    </BuscarOpcoesContext.Provider>
  ));
}

beforeEach(() => abrirLeitor.mockReset());

describe.each([['select', true], ['autocomplete', false]])('QR no picker (%s)', (_modo, completo) => {
  it('um resultado: já fica escolhido', async () => {
    abrirLeitor.mockResolvedValue('tomate');
    const { getMethods } = renderizar(completo);
    await userEvent.click(await screen.findByRole('button', { name: 'Ler QR Code' }));
    await waitFor(() => expect(getMethods().getValues('produto')).toBe('3'));
  });

  it('vários resultados: avisa para escolher e não escolhe', async () => {
    abrirLeitor.mockResolvedValue('alface');
    const { getMethods } = renderizar(completo);
    await userEvent.click(await screen.findByRole('button', { name: 'Ler QR Code' }));
    expect(await screen.findByText(/2 opções para "alface"/i)).toBeInTheDocument();
    expect(getMethods().getValues('produto')).toBeFalsy();
  });

  it('nenhum resultado: avisa', async () => {
    abrirLeitor.mockResolvedValue('banana');
    renderizar(completo);
    await userEvent.click(await screen.findByRole('button', { name: 'Ler QR Code' }));
    expect(await screen.findByText(/nada encontrado para "banana"/i)).toBeInTheDocument();
  });

  it('leitor fechado sem ler: nada muda', async () => {
    abrirLeitor.mockResolvedValue(null);
    const { getMethods } = renderizar(completo);
    await userEvent.click(await screen.findByRole('button', { name: 'Ler QR Code' }));
    expect(getMethods().getValues('produto')).toBeFalsy();
  });
});

it('sem config.qrcode não há o botão', async () => {
  renderizar(true, { ...campo, config: {} });
  await screen.findByRole('combobox');
  expect(screen.queryByRole('button', { name: 'Ler QR Code' })).not.toBeInTheDocument();
});
