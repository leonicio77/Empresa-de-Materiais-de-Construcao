import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PhoneField } from './PhoneField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { FieldSchema } from '../../types/schema';

const field: FieldSchema = {
  name: 'telefone',
  type: 'telefone',
  label: 'Telefone',
  required: false,
  options: null,
  fk: null,
  config: {},
};

describe('PhoneField', () => {
  it('renders a labeled input', () => {
    renderWithForm(() => <PhoneField field={field} />);
    expect(screen.getByLabelText('Telefone')).toBeInTheDocument();
  });

  it('masks digits and stores the formatted value', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <PhoneField field={field} />);

    const input = screen.getByLabelText('Telefone');
    await user.type(input, '11999999999');

    expect(input).toHaveValue('(11) 99999-9999');
    expect(getMethods().getValues('telefone')).toBe('(11) 99999-9999');
  });
});
