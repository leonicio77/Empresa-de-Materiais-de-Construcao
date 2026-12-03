import { createContext, useContext } from 'react';
import { get, useFormContext } from 'react-hook-form';
import type { FieldSchema } from '../../types/schema';

/** Prefixo dos ids dos campos, definido por DynamicForm (idPrefix). */
export const FieldIdPrefixContext = createContext('');

/** id do controle do campo: único na página quando o formulário tem idPrefix. */
export function useFieldId(name: string): string {
  return useContext(FieldIdPrefixContext) + name;
}

/** Junta nomes de classe, ignorando os vazios. */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

/** Classes estáveis do wrapper do campo, usadas pelo CSS da app hospedeira. */
export function fieldClassName(field: FieldSchema, extra?: string): string {
  return cx('pci-field', extra, field.required && 'pci-field-required', field.readonly && 'pci-field-calculado');
}

/** Mensagem de erro do campo, inclusive com nome aninhado (linha de inline: `itens.0.produto`). */
export function useFieldError(name: string): string | undefined {
  const {
    formState: { errors },
  } = useFormContext();
  return get(errors, name)?.message as string | undefined;
}
