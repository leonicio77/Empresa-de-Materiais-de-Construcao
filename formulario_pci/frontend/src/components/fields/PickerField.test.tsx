import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PickerField } from './PickerField';
import { BuscarOpcoesContext } from './opcoes';
import { AtributosContext } from '../AtributosContext';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { BuscarOpcoes, FieldSchema } from '../../types/schema';

const staticField: FieldSchema = {
  name: 'categoria',
  type: 'picker',
  label: 'Categoria',
  required: true,
  options: [
    { label: 'Eletrônicos', value: 1 },
    { label: 'Livros', value: 2 },
  ],
  fk: null,
  config: {},
};

const fkField: FieldSchema = {
  name: 'fornecedor',
  type: 'picker',
  label: 'Fornecedor',
  required: true,
  options: null,
  fk: { endpoint: '/api/formularios/compra/opcoes/fornecedor/', labelField: 'label' },
  config: {},
};

const FORNECEDORES = [
  { label: 'Acme Ltda', value: 7 },
  { label: 'Beta SA', value: 8 },
];

function renderComBusca(buscar: BuscarOpcoes, defaultValues?: Record<string, unknown>) {
  return renderWithForm(
    () => (
      <BuscarOpcoesContext.Provider value={buscar}>
        <PickerField field={fkField} />
      </BuscarOpcoesContext.Provider>
    ),
    { defaultValues },
  );
}

/** Espera a primeira página de opções: até lá o campo é um select desabilitado. */
async function aguardarOpcoes() {
  await waitFor(() => expect(screen.queryByText(/carregando/i)).not.toBeInTheDocument());
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PickerField', () => {
  it('renders options straight from field.options without fetching', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    renderWithForm(() => <PickerField field={staticField} />);

    expect(screen.getByRole('option', { name: 'Eletrônicos' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Livros' })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('lets the user pick a static option', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <PickerField field={staticField} />);

    await user.selectOptions(screen.getByLabelText('Categoria'), '2');

    expect(getMethods().getValues('categoria')).toBe('2');
  });

  it('por padrão busca no endpoint do campo, com o cookie de sessão', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ opcoes: FORNECEDORES, completo: true }) }),
    );

    renderWithForm(() => <PickerField field={fkField} />);

    expect(await screen.findByRole('option', { name: 'Acme Ltda' })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(
      '/api/formularios/compra/opcoes/fornecedor/',
      expect.objectContaining({ credentials: 'same-origin' }),
    );
  });

  it('lista completa vira select', async () => {
    const buscar = vi.fn<BuscarOpcoes>().mockResolvedValue({ opcoes: FORNECEDORES, completo: true });
    const user = userEvent.setup();
    const { getMethods } = renderComBusca(buscar);

    await aguardarOpcoes();
    await user.selectOptions(screen.getByLabelText('Fornecedor'), '8');

    expect(getMethods().getValues('fornecedor')).toBe('8');
    expect(buscar).toHaveBeenCalledWith(fkField, {});
  });

  it('shows a loading state while fetching options', async () => {
    renderComBusca(vi.fn<BuscarOpcoes>().mockResolvedValue({ opcoes: FORNECEDORES, completo: true }));

    expect(screen.getByText(/carregando/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/carregando/i)).not.toBeInTheDocument());
  });

  it('shows an error when fetching options fails', async () => {
    renderComBusca(vi.fn<BuscarOpcoes>().mockRejectedValue(new Error('500')));

    expect(await screen.findByRole('alert')).toHaveTextContent(/erro ao carregar/i);
  });

  it('lista grande vira autocomplete: busca, teclado e escolha', async () => {
    const buscar = vi.fn<BuscarOpcoes>().mockImplementation(async (_campo, filtro) => ({
      opcoes: filtro.busca ? FORNECEDORES.filter((f) => f.label.toLowerCase().includes(filtro.busca!)) : FORNECEDORES,
      completo: false,
    }));
    const user = userEvent.setup();
    const { getMethods } = renderComBusca(buscar);

    await aguardarOpcoes();
    const entrada = screen.getByRole('combobox', { name: 'Fornecedor' });
    await user.click(entrada);
    await user.type(entrada, 'bet');

    expect(await screen.findByRole('option', { name: 'Beta SA' })).toBeInTheDocument();
    expect(buscar).toHaveBeenCalledWith(fkField, { busca: 'bet' });
    await user.keyboard('{ArrowDown}{Enter}');

    expect(getMethods().getValues('fornecedor')).toBe('8');
    expect(entrada).toHaveValue('Beta SA');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('Esc fecha a lista sem escolher', async () => {
    const buscar = vi.fn<BuscarOpcoes>().mockResolvedValue({ opcoes: FORNECEDORES, completo: false });
    const user = userEvent.setup();
    const { getMethods } = renderComBusca(buscar);

    await aguardarOpcoes();
    await user.click(screen.getByRole('combobox', { name: 'Fornecedor' }));
    await screen.findByRole('option', { name: 'Acme Ltda' });
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(getMethods().getValues('fornecedor')).toBeFalsy();
  });

  it('valor inicial busca o rótulo pelo id', async () => {
    const buscar = vi.fn<BuscarOpcoes>().mockImplementation(async (_campo, filtro) =>
      filtro.ids ? { opcoes: [FORNECEDORES[0]!], completo: false } : { opcoes: FORNECEDORES, completo: false },
    );

    renderComBusca(buscar, { fornecedor: 7 });

    await aguardarOpcoes();
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Fornecedor' })).toHaveValue('Acme Ltda'));
    expect(buscar).toHaveBeenCalledWith(fkField, { ids: ['7'] });
  });
});

describe('PickerField: atributos das opções (condições com via)', () => {
  const comAtributos = { ...fkField, fk: { ...fkField.fk!, atributos: ['pais'] } };
  const OPCOES = [
    { label: 'Acme Ltda', value: 7, atributos: { pais: 'BR' } },
    { label: 'Beta SA', value: 8, atributos: { pais: 'PT' } },
  ];

  function renderRegistrando(completo: boolean, defaultValues?: Record<string, unknown>) {
    const registrar = vi.fn();
    const buscar: BuscarOpcoes = vi.fn(async (_f, filtro) => ({
      opcoes: filtro.ids ? OPCOES.filter((o) => filtro.ids!.includes(String(o.value))) : OPCOES,
      completo,
    }));
    renderWithForm(
      () => (
        <BuscarOpcoesContext.Provider value={buscar}>
          <AtributosContext.Provider value={registrar}>
            <PickerField field={comAtributos} />
          </AtributosContext.Provider>
        </BuscarOpcoesContext.Provider>
      ),
      { defaultValues },
    );
    return registrar;
  }

  it('select: registra ao escolher e troca ao mudar de opção', async () => {
    const user = userEvent.setup();
    const registrar = renderRegistrando(true);
    await aguardarOpcoes();
    expect(registrar).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('Fornecedor'), '7');
    await waitFor(() => expect(registrar).toHaveBeenLastCalledWith('fornecedor', '7', { pais: 'BR' }));
    await user.selectOptions(screen.getByLabelText('Fornecedor'), '8');
    await waitFor(() => expect(registrar).toHaveBeenLastCalledWith('fornecedor', '8', { pais: 'PT' }));
    expect(registrar).toHaveBeenCalledWith('fornecedor', '7', undefined);
  });

  it('autocomplete: valor inicial busca por ids e registra os atributos', async () => {
    const registrar = renderRegistrando(false, { fornecedor: 8 });
    await waitFor(() => expect(registrar).toHaveBeenCalledWith('fornecedor', '8', { pais: 'PT' }));
  });
});
