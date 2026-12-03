import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { BuscarOpcoes, FieldSchema } from '../../types/schema';
import { Campo, EscondidosContext } from '../Campo';
import { BuscarOpcoesContext } from './opcoes';
import { SomenteLeitura } from './SomenteLeitura';

function criarCampo(parcial: Partial<FieldSchema>): FieldSchema {
  return {
    name: 'campo',
    type: 'text',
    label: 'Campo',
    required: false,
    options: null,
    fk: null,
    config: {},
    somenteLeitura: true,
    ...parcial,
  };
}

const FORNECEDORES = [
  { label: 'Acme Ltda', value: 7 },
  { label: 'Beta SA', value: 8 },
];

describe('SomenteLeitura', () => {
  it('mostra texto simples sem controles de entrada', () => {
    const field = criarCampo({ name: 'nome', label: 'Nome' });
    const { container } = renderWithForm(() => <SomenteLeitura field={field} />, {
      defaultValues: { nome: 'Maria' },
    });

    expect(screen.getByLabelText('Nome')).toHaveTextContent('Maria');
    expect(container.querySelector('input, select, textarea')).toBeNull();
  });

  it('mostra travessão quando o valor é vazio', () => {
    const texto = criarCampo({ name: 'obs', label: 'Observação' });
    const multi = criarCampo({ name: 'tags', type: 'multi', label: 'Tags' });
    renderWithForm(
      () => (
        <>
          <SomenteLeitura field={texto} />
          <SomenteLeitura field={multi} />
        </>
      ),
      { defaultValues: { obs: '', tags: [] } },
    );

    expect(screen.getByLabelText('Observação')).toHaveTextContent('—');
    expect(screen.getByLabelText('Tags')).toHaveTextContent('—');
  });

  it('mostra Sim e Não para checkbox', () => {
    const sim = criarCampo({ name: 'ativo', type: 'checkbox', label: 'Ativo' });
    const nao = criarCampo({ name: 'arquivado', type: 'checkbox', label: 'Arquivado' });
    renderWithForm(
      () => (
        <>
          <SomenteLeitura field={sim} />
          <SomenteLeitura field={nao} />
        </>
      ),
      { defaultValues: { ativo: true, arquivado: false } },
    );

    expect(screen.getByLabelText('Ativo')).toHaveTextContent('Sim');
    expect(screen.getByLabelText('Arquivado')).toHaveTextContent('Não');
  });

  it('mostra o rótulo da opção em picker sem fk', () => {
    const categoria = criarCampo({
      name: 'categoria',
      type: 'picker',
      label: 'Categoria',
      options: [
        { label: 'Eletrônicos', value: 1 },
        { label: 'Livros', value: 2 },
      ],
    });
    renderWithForm(() => <SomenteLeitura field={categoria} />, {
      defaultValues: { categoria: 2 },
    });

    expect(screen.getByLabelText('Categoria')).toHaveTextContent('Livros');
  });

  it('picker com fk mostra reticências enquanto carrega e depois o rótulo', async () => {
    const fkField = criarCampo({
      name: 'fornecedor',
      type: 'picker',
      label: 'Fornecedor',
      fk: { endpoint: '/api/formularios/compra/opcoes/fornecedor/', labelField: 'label' },
    });
    const buscar = vi.fn<BuscarOpcoes>().mockResolvedValue({ opcoes: [FORNECEDORES[0]!], completo: false });

    const { container } = renderWithForm(
      () => (
        <BuscarOpcoesContext.Provider value={buscar}>
          <SomenteLeitura field={fkField} />
        </BuscarOpcoesContext.Provider>
      ),
      { defaultValues: { fornecedor: '7' } },
    );

    expect(screen.getByLabelText('Fornecedor')).toHaveTextContent('…');
    await waitFor(() => expect(screen.getByLabelText('Fornecedor')).toHaveTextContent('Acme Ltda'));
    expect(buscar).toHaveBeenCalledWith(fkField, { ids: ['7'] });
    expect(container.querySelector('input, select, textarea')).toBeNull();
  });

  it('picker com fk mostra o valor bruto quando a busca falha', async () => {
    const fkField = criarCampo({
      name: 'fornecedor',
      type: 'picker',
      label: 'Fornecedor',
      fk: { endpoint: '/api/formularios/compra/opcoes/fornecedor/', labelField: 'label' },
    });
    const buscar = vi.fn<BuscarOpcoes>().mockRejectedValue(new Error('500'));

    renderWithForm(
      () => (
        <BuscarOpcoesContext.Provider value={buscar}>
          <SomenteLeitura field={fkField} />
        </BuscarOpcoesContext.Provider>
      ),
      { defaultValues: { fornecedor: '7' } },
    );

    await waitFor(() => expect(screen.getByLabelText('Fornecedor')).toHaveTextContent('7'));
  });

  it('multi com fk junta os rótulos por vírgula na ordem dos valores', async () => {
    const multiFk = criarCampo({
      name: 'fornecedores',
      type: 'multi',
      label: 'Fornecedores',
      fk: { endpoint: '/api/formularios/compra/opcoes/fornecedores/', labelField: 'label' },
    });
    const buscar = vi.fn<BuscarOpcoes>().mockResolvedValue({ opcoes: FORNECEDORES, completo: false });

    renderWithForm(
      () => (
        <BuscarOpcoesContext.Provider value={buscar}>
          <SomenteLeitura field={multiFk} />
        </BuscarOpcoesContext.Provider>
      ),
      { defaultValues: { fornecedores: ['8', '7'] } },
    );

    await waitFor(() => expect(screen.getByLabelText('Fornecedores')).toHaveTextContent('Beta SA, Acme Ltda'));
    expect(buscar).toHaveBeenCalledWith(multiFk, { ids: ['8', '7'] });
  });

  it('formata número, preço e data', () => {
    const quantidade = criarCampo({ name: 'quantidade', type: 'number', label: 'Quantidade' });
    const preco = criarCampo({ name: 'preco', type: 'preco', label: 'Preço' });
    const data = criarCampo({ name: 'entrega', type: 'data', label: 'Entrega' });

    renderWithForm(
      () => (
        <>
          <SomenteLeitura field={quantidade} />
          <SomenteLeitura field={preco} />
          <SomenteLeitura field={data} />
        </>
      ),
      { defaultValues: { quantidade: 1234.5, preco: 10, entrega: '2026-11-18' } },
    );

    expect(screen.getByLabelText('Quantidade')).toHaveTextContent('1.234,5');
    expect(screen.getByLabelText('Preço').textContent?.replace(/\s+/g, ' ')).toBe('R$ 10,00');
    expect(screen.getByLabelText('Entrega')).toHaveTextContent('18/11/2026');
  });
});

describe('Campo com somenteLeitura', () => {
  it('não renderiza input quando somenteLeitura é verdadeiro e respeita escondidos', () => {
    const visivel = criarCampo({ name: 'codigo', type: 'text', label: 'Código', somenteLeitura: true });
    const escondido = criarCampo({ name: 'segredo', type: 'text', label: 'Segredo', somenteLeitura: true });

    const { container } = renderWithForm(
      () => (
        <EscondidosContext.Provider value={new Set(['segredo'])}>
          <Campo field={visivel} />
          <Campo field={escondido} />
        </EscondidosContext.Provider>
      ),
      { defaultValues: { codigo: 'ABC-123', segredo: 'Oculto' } },
    );

    expect(screen.getByLabelText('Código')).toHaveTextContent('ABC-123');
    expect(screen.queryByLabelText('Segredo')).not.toBeInTheDocument();
    expect(container.querySelector('input, select, textarea')).toBeNull();
  });
});
