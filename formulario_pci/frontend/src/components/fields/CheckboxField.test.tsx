import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CheckboxField } from './CheckboxField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { FieldSchema } from '../../types/schema';

const field: FieldSchema = {
  name: 'aceita',
  type: 'checkbox',
  label: 'Aceito os termos',
  required: false,
  options: null,
  fk: null,
  config: {},
};

describe('CheckboxField', () => {
  it('renders an unchecked checkbox by default', () => {
    renderWithForm(() => <CheckboxField field={field} />);
    expect(screen.getByLabelText('Aceito os termos')).not.toBeChecked();
  });

  it('updates form state when clicked', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <CheckboxField field={field} />);

    await user.click(screen.getByLabelText('Aceito os termos'));

    expect(getMethods().getValues('aceita')).toBe(true);
  });
});
