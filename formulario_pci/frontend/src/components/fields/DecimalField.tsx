import { Controller, useFormContext } from 'react-hook-form';
import { IMaskInput } from 'react-imask';
import type { FieldComponentProps } from '../../registry/fieldRegistry';
import { fieldClassName, useFieldId, useFieldError } from './fieldProps';

export function DecimalField({ field }: FieldComponentProps) {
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
            readOnly={field.readonly}
            mask={Number}
            radix=","
            mapToRadix={['.']}
            scale={2}
            unmask
            value={value == null ? '' : String(value)}
            onAccept={(unmaskedValue: string) => {
              onChange(unmaskedValue === '' ? undefined : Number(unmaskedValue));
            }}
            inputRef={ref}
          />
        )}
      />
      {error && <span role="alert" className="pci-field-error">{error}</span>}
    </div>
  );
}
