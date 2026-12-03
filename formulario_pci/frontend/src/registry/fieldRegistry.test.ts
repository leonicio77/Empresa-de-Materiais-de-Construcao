import { describe, expect, it } from 'vitest';
import { fieldRegistry } from './fieldRegistry';
import { TextField } from '../components/fields/TextField';
import { TextareaField } from '../components/fields/TextareaField';
import { NumberField } from '../components/fields/NumberField';
import { CheckboxField } from '../components/fields/CheckboxField';
import { DateField } from '../components/fields/DateField';
import { EmailField } from '../components/fields/EmailField';
import { PhoneField } from '../components/fields/PhoneField';
import { DocumentField } from '../components/fields/DocumentField';
import { DecimalField } from '../components/fields/DecimalField';
import { PickerField } from '../components/fields/PickerField';
import { QRCodeField } from '../components/fields/QRCodeField';

describe('fieldRegistry', () => {
  it('maps every Fase 1 field type to its component', () => {
    expect(fieldRegistry.text).toBe(TextField);
    expect(fieldRegistry.textarea).toBe(TextareaField);
    expect(fieldRegistry.number).toBe(NumberField);
    expect(fieldRegistry.checkbox).toBe(CheckboxField);
    expect(fieldRegistry.data).toBe(DateField);
    expect(fieldRegistry.email).toBe(EmailField);
    expect(fieldRegistry.telefone).toBe(PhoneField);
    expect(fieldRegistry.cpf).toBe(DocumentField);
    expect(fieldRegistry.cnpj).toBe(DocumentField);
    expect(fieldRegistry.preco).toBe(DecimalField);
    expect(fieldRegistry.peso).toBe(DecimalField);
  });
});

describe('fieldRegistry (Fase 2)', () => {
  it('maps picker to PickerField', () => {
    expect(fieldRegistry.picker).toBe(PickerField);
  });
});

describe('fieldRegistry (QR Code)', () => {
  it('maps qrcode to QRCodeField', () => {
    expect(fieldRegistry.qrcode).toBe(QRCodeField);
  });
});
