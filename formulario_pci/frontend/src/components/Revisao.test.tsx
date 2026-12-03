import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BuscarOpcoesContext } from './fields/opcoes';
import { Revisao } from './Revisao';
import type { Etapa } from './etapas';
import type { BuscarOpcoes, FieldSchema } from '../types/schema';

const base = { required: false, options: null, fk: null, config: {} };
const campos: FieldSchema[] = [
  { ...base, name: 'cliente', type: 'text', label: 'Cliente' },
  { ...base, name: 'ativo', type: 'checkbox', label: 'Ativo' },
  { ...base, name: 'entrega', type: 'data', label: 'Entrega' },
  { ...base, name: 'cor', type: 'picker', label: 'Cor', options: [{ value: 'az', label: 'Azul' }] },
  { ...base, name: 'obs', type: 'textarea', label: 'Observação' },
];
const produto: FieldSchema = { ...base, name: 'produto', type: 'picker', label: 'Produto', fk: { endpoint: '/op/', labelField: 'label' } };
const etapas: Etapa[] = [
  { titulo: 'Dados', fields: campos, nested: [] },
  { titulo: 'Itens', fields: [], nested: [{ name: 'itens', label: 'Itens', min: 0, max: null, fields: [produto] }] },
];

function renderizar(onEditar = vi.fn(), onConfirmar = vi.fn()) {
  const buscar: BuscarOpcoes = vi.fn(async () => ({ opcoes: [{ value: 7, label: 'Caneta' }], completo: false }));
  render(
    <BuscarOpcoesContext.Provider value={buscar}>
      <Revisao
        etapas={etapas}
        valores={{ cliente: 'Ana', ativo: true, entrega: '2026-10-01', cor: 'az', obs: '', itens: [{ produto: '7' }] }}
        enviando={false}
        onEditar={onEditar}
        onConfirmar={onConfirmar}
        confirmarLabel="Enviar"
      />
    </BuscarOpcoesContext.Provider>,
  );
  return { buscar, onEditar, onConfirmar };
}

describe('Revisao', () => {
  it('mostra os valores formatados, com o rótulo das opções', async () => {
    const { buscar } = renderizar();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByText('Sim')).toBeInTheDocument();
    expect(screen.getByText('01/10/2026')).toBeInTheDocument();
    expect(screen.getByText('Azul')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(await screen.findByText('Caneta')).toBeInTheDocument();
    expect(buscar).toHaveBeenCalledWith(produto, { ids: ['7'] });
  });

  it('Editar volta para a etapa e Confirmar envia', async () => {
    const user = userEvent.setup();
    const { onEditar, onConfirmar } = renderizar();
    await user.click(screen.getByRole('button', { name: 'Editar Itens' }));
    expect(onEditar).toHaveBeenCalledWith(1);
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(onConfirmar).toHaveBeenCalled();
  });
});
