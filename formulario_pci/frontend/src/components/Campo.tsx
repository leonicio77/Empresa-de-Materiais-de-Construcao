import { createContext, useContext } from 'react';
import { fieldRegistry } from '../registry/fieldRegistry';
import type { FieldSchema } from '../types/schema';
import { SomenteLeitura } from './fields/SomenteLeitura';

/** Caminhos dos campos escondidos agora (definido por DynamicForm). */
export const EscondidosContext = createContext<Set<string>>(new Set());

/** Um campo pelo fieldRegistry; nada se o tipo é desconhecido ou o campo está escondido. */
export function Campo({ field }: { field: FieldSchema }) {
  const escondidos = useContext(EscondidosContext);
  if (escondidos.has(field.name)) return null;
  if (field.somenteLeitura) return <SomenteLeitura field={field} />;
  const FieldComponent = fieldRegistry[field.type];
  if (!FieldComponent) return null;
  return <FieldComponent field={field} />;
}
