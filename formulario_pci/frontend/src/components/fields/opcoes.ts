import { createContext, useContext, useEffect, useState } from 'react';
import type { BuscarOpcoes, FieldOption, FieldSchema } from '../../types/schema';

/** Padrão: GET no endpoint do campo com o cookie de sessão. */
export const buscarOpcoesPadrao: BuscarOpcoes = async (field, filtro) => {
  const parametros = new URLSearchParams();
  if (filtro.busca) parametros.set('busca', filtro.busca);
  if (filtro.ids?.length) parametros.set('ids', filtro.ids.join(','));
  const query = parametros.toString();
  const res = await fetch(field.fk!.endpoint + (query ? `?${query}` : ''), {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Falha ao carregar opções (${res.status})`);
  return res.json();
};

/** Definido por DynamicForm (prop buscarOpcoes). */
export const BuscarOpcoesContext = createContext<BuscarOpcoes>(buscarOpcoesPadrao);

export function useBuscarOpcoes(): BuscarOpcoes {
  return useContext(BuscarOpcoesContext);
}

export type EstadoOpcoes =
  | { status: 'carregando' }
  | { status: 'ok'; opcoes: FieldOption[]; completo: boolean }
  | { status: 'erro' };

/** Primeira página de opções de um campo FK/M2M: decide entre lista completa e autocomplete. */
export function useOpcoesIniciais(field: FieldSchema): EstadoOpcoes {
  const buscar = useBuscarOpcoes();
  const [estado, setEstado] = useState<EstadoOpcoes>({ status: 'carregando' });

  useEffect(() => {
    let vivo = true;
    setEstado({ status: 'carregando' });
    buscar(field, {}).then(
      (resposta) => { if (vivo) setEstado({ status: 'ok', ...resposta }); },
      () => { if (vivo) setEstado({ status: 'erro' }); },
    );
    return () => { vivo = false; };
  }, [buscar, field]);

  return estado;
}
