import { Controller, useFormContext } from 'react-hook-form';
import { IMaskInput } from 'react-imask';
import type { FieldComponentProps } from '../../registry/fieldRegistry';
import { fieldClassName, useFieldId, useFieldError } from './fieldProps';

const MASKS: Record<string, string> = {
  cpf: '000.000.000-00',
  cnpj: '00.000.000/0000-00',
};

export function DocumentField({ field }: FieldComponentProps) {
  const id = useFieldId(field.name);
  const {
    control,
  } = useFormContext();
  const error = useFieldError(field.name);
  const mask = MASKS[field.type] ?? MASKS.cpf;

  return (
    <div className={fieldClassName(field)}>
      <label htmlFor={id}>{field.label}</label>
      <Controller
        name={field.name}
        control={control}
        render={({ field: { onChange, value, ref } }) => (
          <IMaskInput
            id={id}
            mask={mask}
            value={value ?? ''}
            onAccept={(val: string) => onChange(val)}
            inputRef={ref}
          />
        )}
      />
      {error && <span role="alert" className="pci-field-error">{error}</span>}
    </div>
  );
}
