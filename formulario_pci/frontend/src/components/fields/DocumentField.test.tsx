import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DocumentField } from './DocumentField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { FieldSchema } from '../../types/schema';

const cpfField: FieldSchema = {
  name: 'cpf',
  type: 'cpf',
  label: 'CPF',
  required: true,
  options: null,
  fk: null,
  config: {},
};

const cnpjField: FieldSchema = {
  name: 'cnpj',
  type: 'cnpj',
  label: 'CNPJ',
  required: true,
  options: null,
  fk: null,
  config: {},
};

describe('DocumentField', () => {
  it('masks a CPF as the user types', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <DocumentField field={cpfField} />);

    const input = screen.getByLabelText('CPF');
    await user.type(input, '12345678901');

    expect(input).toHaveValue('123.456.789-01');
    expect(getMethods().getValues('cpf')).toBe('123.456.789-01');
  });

  it('masks a CNPJ as the user types', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <DocumentField field={cnpjField} />);

    const input = screen.getByLabelText('CNPJ');
    await user.type(input, '12345678000199');

    expect(input).toHaveValue('12.345.678/0001-99');
    expect(getMethods().getValues('cnpj')).toBe('12.345.678/0001-99');
  });
});
