import { useFormContext } from 'react-hook-form';
import type { FieldComponentProps } from '../../registry/fieldRegistry';
import { fieldClassName, useFieldId } from './fieldProps';

export function CheckboxField({ field }: FieldComponentProps) {
  const id = useFieldId(field.name);
  const { register } = useFormContext();

  return (
    <div className={fieldClassName(field, 'pci-field-checkbox')}>
      <label htmlFor={id}>
        <input id={id} type="checkbox" {...register(field.name)} />
        {field.label}
      </label>
    </div>
  );
}
