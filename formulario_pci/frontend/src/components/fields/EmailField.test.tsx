import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EmailField } from './EmailField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { FieldSchema } from '../../types/schema';

const field: FieldSchema = {
  name: 'email',
  type: 'email',
  label: 'E-mail',
  required: true,
  options: null,
  fk: null,
  config: {},
};

describe('EmailField', () => {
  it('renders an email input with its label', () => {
    renderWithForm(() => <EmailField field={field} />);
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('type', 'email');
  });

  it('updates form state as the user types', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <EmailField field={field} />);

    await user.type(screen.getByLabelText('E-mail'), 'maria@example.com');

    expect(getMethods().getValues('email')).toBe('maria@example.com');
  });
});
