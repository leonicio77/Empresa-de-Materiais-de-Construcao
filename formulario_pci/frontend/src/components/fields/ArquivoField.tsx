import { Controller, useFormContext } from 'react-hook-form';
import type { FieldComponentProps } from '../../registry/fieldRegistry';
import { fieldClassName, useFieldId, useFieldError } from './fieldProps';

/**
 * Um arquivo (FileField). config.aceitar: extensões (".xml,.json"); config.max_mb:
 * limite (o servidor confere os dois). O valor é o File escolhido; o formulário
 * com arquivo vai como multipart e só com internet (não entra na fila offline).
 */
export function ArquivoField({ field }: FieldComponentProps) {
  const id = useFieldId(field.name);
  const { control } = useFormContext();
  const error = useFieldError(field.name);
  const aceitar = typeof field.config.aceitar === 'string' ? field.config.aceitar : undefined;
  const maxMb = typeof field.config.max_mb === 'number' ? field.config.max_mb : 5;

  return (
    <div className={fieldClassName(field, 'pci-field-arquivo')}>
      <label htmlFor={id}>{field.label}</label>
      <Controller
        name={field.name}
        control={control}
        render={({ field: { onChange, onBlur, ref } }) => (
          <input
            id={id}
            type="file"
            accept={aceitar}
            onChange={(e) => onChange(e.target.files?.[0] ?? null)}
            onBlur={onBlur}
            ref={ref}
            disabled={field.config.disabled === true}
          />
        )}
      />
      <small className="pci-field-ajuda">
        {aceitar ? `${aceitar.split(',').map((e) => e.trim()).join(', ')}, ` : ''}até {maxMb} MB. Este envio precisa de internet.
      </small>
      {error && <span role="alert" className="pci-field-error">{error}</span>}
    </div>
  );
}
