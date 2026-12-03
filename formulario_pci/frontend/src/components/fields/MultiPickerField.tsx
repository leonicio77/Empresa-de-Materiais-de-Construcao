import { useFormContext } from 'react-hook-form';
import type { FieldComponentProps } from '../../registry/fieldRegistry';
import type { FieldOption, FieldSchema } from '../../types/schema';
import { Autocomplete } from './Autocomplete';
import { fieldClassName, useFieldId, useFieldError } from './fieldProps';
import { useOpcoesIniciais } from './opcoes';

/**
 * Seleção múltipla (M2M). Lista completa → checkboxes; lista grande →
 * autocomplete com chips. O valor é sempre uma lista de ids (texto).
 */
export function MultiPickerField({ field }: FieldComponentProps) {
  if (!field.fk) return <Checkboxes field={field} opcoes={field.options ?? []} />;
  return <MultiRelacional field={field} />;
}

function MultiRelacional({ field }: { field: FieldSchema }) {
  const estado = useOpcoesIniciais(field);
  if (estado.status === 'ok') {
    return estado.completo ? <Checkboxes field={field} opcoes={estado.opcoes} /> : <Autocomplete field={field} multiplo />;
  }
  return (
    <div className={fieldClassName(field, 'pci-field-multi')}>
      <span>{field.label}</span>
      {estado.status === 'erro' ? (
        <span role="alert" className="pci-field-error">Erro ao carregar opções.</span>
      ) : (
        <span>Carregando opções…</span>
      )}
    </div>
  );
}

function Checkboxes({ field, opcoes }: { field: FieldSchema; opcoes: FieldOption[] }) {
  const id = useFieldId(field.name);
  const {
    register,
  } = useFormContext();
  const error = useFieldError(field.name);

  return (
    <fieldset className={fieldClassName(field, 'pci-field-multi')}>
      <legend>{field.label}</legend>
      {opcoes.map((opcao) => (
        <label key={opcao.value} htmlFor={`${id}-${opcao.value}`}>
          <input id={`${id}-${opcao.value}`} type="checkbox" value={String(opcao.value)} {...register(field.name)} />
          {opcao.label}
        </label>
      ))}
      {error && <span role="alert" className="pci-field-error">{error}</span>}
    </fieldset>
  );
}
