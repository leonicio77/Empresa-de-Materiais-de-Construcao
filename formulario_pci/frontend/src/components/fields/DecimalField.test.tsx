import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DecimalField } from './DecimalField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { FieldSchema } from '../../types/schema';

const field: FieldSchema = {
  name: 'valor',
  type: 'preco',
  label: 'Valor',
  required: true,
  options: null,
  fk: null,
  config: {},
};

describe('DecimalField', () => {
  it('renders a labeled input', () => {
    renderWithForm(() => <DecimalField field={field} />);
    expect(screen.getByLabelText('Valor')).toBeInTheDocument();
  });

  it('stores the typed value as a number with a dot decimal separator', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <DecimalField field={field} />);

    await user.type(screen.getByLabelText('Valor'), '19,90');

    expect(getMethods().getValues('valor')).toBe(19.9);
  });
});
