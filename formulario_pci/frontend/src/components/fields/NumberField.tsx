import { useFormContext } from 'react-hook-form';
import type { FieldComponentProps } from '../../registry/fieldRegistry';
import { fieldClassName, useFieldId, useFieldError } from './fieldProps';

export function NumberField({ field }: FieldComponentProps) {
  const id = useFieldId(field.name);
  const {
    register,
  } = useFormContext();
  const error = useFieldError(field.name);
  // Decimal do model: `config.passo` vem do servidor ("0.01", "any"). Sem ele (inteiro),
  // o step padrão 1 do navegador vale.
  const passo = typeof field.config?.passo === 'string' ? field.config.passo : undefined;

  return (
    <div className={fieldClassName(field)}>
      <label htmlFor={id}>{field.label}</label>
      <input
        id={id}
        type="number"
        step={passo}
        readOnly={field.readonly}
        {...register(field.name, { valueAsNumber: true })}
      />
      {error && <span role="alert" className="pci-field-error">{error}</span>}
    </div>
  );
}
