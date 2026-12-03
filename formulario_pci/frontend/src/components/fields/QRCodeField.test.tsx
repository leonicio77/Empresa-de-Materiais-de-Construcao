import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { abrirLeitorQRCode } from '@pci/leitor-qrcode';
import { QRCodeField } from './QRCodeField';
import { renderWithForm } from '../../test-utils/renderWithForm';
import type { FieldSchema } from '../../types/schema';

vi.mock('@pci/leitor-qrcode', () => ({ abrirLeitorQRCode: vi.fn() }));

const abrirLeitor = vi.mocked(abrirLeitorQRCode);

function campo(extra: Partial<FieldSchema> = {}): FieldSchema {
  return {
    name: 'patrimonio',
    type: 'qrcode',
    label: 'Patrimônio',
    required: false,
    options: null,
    fk: null,
    config: {},
    ...extra,
  };
}

beforeEach(() => {
  abrirLeitor.mockReset();
});

describe('QRCodeField', () => {
  it('mostra o label e o valor inicial', () => {
    renderWithForm(() => <QRCodeField field={campo()} />, { defaultValues: { patrimonio: 'PAT-001' } });
    expect(screen.getByLabelText('Patrimônio')).toHaveValue('PAT-001');
    expect(screen.getByRole('button', { name: 'Escanear QR Code' })).toBeInTheDocument();
  });

  it('aceita digitação', async () => {
    const user = userEvent.setup();
    const { getMethods } = renderWithForm(() => <QRCodeField field={campo()} />);
    await user.type(screen.getByLabelText('Patrimônio'), 'ABC');
    expect(getMethods().getValues('patrimonio')).toBe('ABC');
  });

  it('mostra o erro do campo', async () => {
    const { getMethods } = renderWithForm(() => <QRCodeField field={campo()} />);
    act(() => getMethods().setError('patrimonio', { message: 'Obrigatório.' }));
    expect(await screen.findByText('Obrigatório.')).toBeInTheDocument();
  });

  it('mostra o erro de um campo de linha de inline (nome aninhado)', async () => {
    const { getMethods } = renderWithForm(() => <QRCodeField field={campo({ name: 'itens.0.codigo', label: 'Código' })} />);
    act(() => getMethods().setError('itens.0.codigo', { message: 'Inválido.' }));
    expect(await screen.findByText('Inválido.')).toBeInTheDocument();
  });

  it('o botão abre o leitor e o texto lido vai para o formulário', async () => {
    const user = userEvent.setup();
    abrirLeitor.mockResolvedValue('PAT-999');
    const { getMethods } = renderWithForm(() => <QRCodeField field={campo()} />, {
      defaultValues: { patrimonio: 'PAT-001' },
    });

    await user.click(screen.getByRole('button', { name: 'Escanear QR Code' }));

    expect(abrirLeitor).toHaveBeenCalledTimes(1);
    expect(getMethods().getValues('patrimonio')).toBe('PAT-999');
    expect(screen.getByLabelText('Patrimônio')).toHaveValue('PAT-999');
  });

  it('quando o leitor devolve null (cancelado), o valor não muda', async () => {
    const user = userEvent.setup();
    abrirLeitor.mockResolvedValue(null);
    const { getMethods } = renderWithForm(() => <QRCodeField field={campo()} />, {
      defaultValues: { patrimonio: 'PAT-001' },
    });

    await user.click(screen.getByRole('button', { name: 'Escanear QR Code' }));

    expect(abrirLeitor).toHaveBeenCalledTimes(1);
    expect(getMethods().getValues('patrimonio')).toBe('PAT-001');
  });

  it('readOnly deixa o input só leitura e esconde o botão', () => {
    renderWithForm(() => <QRCodeField field={campo({ config: { readOnly: true } })} />);
    expect(screen.getByLabelText('Patrimônio')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Escanear QR Code' })).not.toBeInTheDocument();
  });

  it('disabled desabilita o input e o botão', () => {
    renderWithForm(() => <QRCodeField field={campo({ config: { disabled: true } })} />);
    expect(screen.getByLabelText('Patrimônio')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Escanear QR Code' })).toBeDisabled();
  });

  it('usa as classes estáveis do campo', () => {
    const { container } = renderWithForm(() => <QRCodeField field={campo({ required: true })} />);
    expect(container.firstChild).toHaveClass('pci-field', 'pci-field-qrcode', 'pci-field-required');
  });
});
