import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TextareaField } from './TextareaField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { FieldSchema } from '../../types/schema';

const field: FieldSchema = {
  name: 'observacoes',
  type: 'textarea',
  label: 'Observações',
  required: false,
  options: null,
  fk: null,
  config: {},
};

describe('TextareaField', () => {
  it('renders a labeled textarea', () => {
    renderWithForm(() => <TextareaField field={field} />);
    expect(screen.getByLabelText('Observações').tagName).toBe('TEXTAREA');
  });

  it('updates form state as the user types', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <TextareaField field={field} />);

    await user.type(screen.getByLabelText('Observações'), 'Linha 1');

    expect(getMethods().getValues('observacoes')).toBe('Linha 1');
  });
});
