import type { ComponentType } from 'react';
import type { FieldSchema } from '../types/schema';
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
import { MultiPickerField } from '../components/fields/MultiPickerField';
import { QRCodeField } from '../components/fields/QRCodeField';
import { ArquivoField } from '../components/fields/ArquivoField';

export interface FieldComponentProps {
  field: FieldSchema;
}

export type FieldComponent = ComponentType<FieldComponentProps>;

export const fieldRegistry: Record<string, FieldComponent> = {
  text: TextField,
  textarea: TextareaField,
  number: NumberField,
  checkbox: CheckboxField,
  data: DateField,
  email: EmailField,
  telefone: PhoneField,
  cpf: DocumentField,
  cnpj: DocumentField,
  preco: DecimalField,
  peso: DecimalField,
  picker: PickerField,
  multi: MultiPickerField,
  qrcode: QRCodeField,
  arquivo: ArquivoField,
};
