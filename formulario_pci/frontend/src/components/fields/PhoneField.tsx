import { Controller, useFormContext } from 'react-hook-form';
import { IMaskInput } from 'react-imask';
import type { FieldComponentProps } from '../../registry/fieldRegistry';
import { fieldClassName, useFieldId, useFieldError } from './fieldProps';

export function PhoneField({ field }: FieldComponentProps) {
  const id = useFieldId(field.name);
  const {
    control,
  } = useFormContext();
  const error = useFieldError(field.name);

  return (
    <div className={fieldClassName(field)}>
      <label htmlFor={id}>{field.label}</label>
      <Controller
        name={field.name}
        control={control}
        render={({ field: { onChange, value, ref } }) => (
          <IMaskInput
            id={id}
            mask="(00) 00000-0000"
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
