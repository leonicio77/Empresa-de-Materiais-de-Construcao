import { useFormContext } from 'react-hook-form';
import type { FieldComponentProps } from '../../registry/fieldRegistry';
import { fieldClassName, useFieldId, useFieldError } from './fieldProps';

export function EmailField({ field }: FieldComponentProps) {
  const id = useFieldId(field.name);
  const {
    register,
  } = useFormContext();
  const error = useFieldError(field.name);

  return (
    <div className={fieldClassName(field)}>
      <label htmlFor={id}>{field.label}</label>
      <input id={id} type="email" {...register(field.name)} />
      {error && <span role="alert" className="pci-field-error">{error}</span>}
    </div>
  );
}
