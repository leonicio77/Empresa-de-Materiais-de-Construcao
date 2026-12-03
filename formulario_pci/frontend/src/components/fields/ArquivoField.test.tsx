import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { ArquivoField } from './ArquivoField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import { buildZodSchema } from '../../validation/buildZodSchema';
import { formatarValor } from '../Revisao';
import type { FieldSchema } from '../../types/schema';

function campo(extra: Partial<FieldSchema> = {}): FieldSchema {
  return {
    name: 'arquivo', type: 'arquivo', label: 'Nota fiscal', required: true,
    options: null, fk: null, config: { aceitar: '.xml', max_mb: 2 }, ...extra,
  };
}

describe('ArquivoField', () => {
  it('aceita só as extensões configuradas e avisa que precisa de internet', () => {
    renderWithForm(() => <ArquivoField field={campo()} />);
    const input = screen.getByLabelText('Nota fiscal');
    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', '.xml');
    expect(screen.getByText(/precisa de internet/i)).toBeInTheDocument();
    expect(screen.getByText(/até 2 MB/i)).toBeInTheDocument();
  });

  it('guarda o File escolhido no valor do campo', () => {
    const { getMethods } = renderWithForm(() => <ArquivoField field={campo()} />);
    const arquivo = new File(['<nfe/>'], 'nota.xml', { type: 'text/xml' });
    fireEvent.change(screen.getByLabelText('Nota fiscal'), { target: { files: [arquivo] } });
    expect(getMethods().getValues('arquivo')).toBe(arquivo);
  });
});

describe('validação do campo arquivo', () => {
  it('obrigatório sem arquivo é recusado; com File passa', () => {
    const schema = buildZodSchema([campo()]);
    expect(schema.safeParse({ arquivo: null }).success).toBe(false);
    expect(schema.safeParse({ arquivo: new File(['x'], 'a.xml') }).success).toBe(true);
  });
});

it('na revisão aparece o nome do arquivo', () => {
  expect(formatarValor(campo(), new File(['x'], 'nota.xml'))).toBe('nota.xml');
});
