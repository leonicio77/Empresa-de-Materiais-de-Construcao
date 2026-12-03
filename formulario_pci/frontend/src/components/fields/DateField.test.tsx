import { describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { DateField } from './DateField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { FieldSchema } from '../../types/schema';

const field: FieldSchema = {
  name: 'nascimento',
  type: 'data',
  label: 'Data de nascimento',
  required: true,
  options: null,
  fk: null,
  config: {},
};

describe('DateField', () => {
  it('renders a date input with its label', () => {
    renderWithForm(() => <DateField field={field} />);
    expect(screen.getByLabelText('Data de nascimento')).toHaveAttribute('type', 'date');
  });

  it('updates form state when a date is chosen', () => {
    const { getMethods } = renderWithForm(() => <DateField field={field} />);

    fireEvent.change(screen.getByLabelText('Data de nascimento'), {
      target: { value: '2024-12-31' },
    });

    expect(getMethods().getValues('nascimento')).toBe('2024-12-31');
  });
});
