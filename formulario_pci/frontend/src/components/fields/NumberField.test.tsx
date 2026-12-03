import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NumberField } from './NumberField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { FieldSchema } from '../../types/schema';

const field: FieldSchema = {
  name: 'idade',
  type: 'number',
  label: 'Idade',
  required: true,
  options: null,
  fk: null,
  config: {},
};

describe('NumberField', () => {
  it('renders a number input with its label', () => {
    renderWithForm(() => <NumberField field={field} />);
    expect(screen.getByLabelText('Idade')).toHaveAttribute('type', 'number');
  });

  it('has no step for integers and uses config.passo for decimals', () => {
    const { unmount } = renderWithForm(() => <NumberField field={field} />);
    expect(screen.getByLabelText('Idade')).not.toHaveAttribute('step');
    unmount();
    renderWithForm(() => <NumberField field={{ ...field, config: { passo: '0.01' } }} />);
    expect(screen.getByLabelText('Idade')).toHaveAttribute('step', '0.01');
  });

  it('accepts a decimal value when config.passo allows it', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <NumberField field={{ ...field, config: { passo: 'any' } }} />);

    await user.type(screen.getByLabelText('Idade'), '1.5');

    expect(getMethods().getValues('idade')).toBe(1.5);
    expect((screen.getByLabelText('Idade') as HTMLInputElement).validity.valid).toBe(true);
  });

  it('stores the typed value as a number', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <NumberField field={field} />);

    await user.type(screen.getByLabelText('Idade'), '30');

    expect(getMethods().getValues('idade')).toBe(30);
  });
});
