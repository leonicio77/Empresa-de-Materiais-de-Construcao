import { createContext } from 'react';

/** Avisa o DynamicForm que uma linha existente (com id) foi removida — vira `_removidos` na edição. */
export type RegistrarRemocao = (relacao: string, id: unknown) => void;

export const RemocoesContext = createContext<RegistrarRemocao>(() => {});
