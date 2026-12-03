import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { ConfigApi } from './api';

/** Página atual, gravada nos itens da fila (lista de pendências e "Corrigir"). */
export interface PaginaAtual {
  url: string;
  titulo: string;
}

interface ContextoPaginas {
  api: ConfigApi;
  pagina: PaginaAtual;
  /** Incrementa após uma ação bem-sucedida; blocos dinâmicos recarregam. */
  versaoDados: number;
  recarregarDados: () => void;
}

const Contexto = createContext<ContextoPaginas | null>(null);

export function ProvedorPaginas({ api, pagina, children }: { api: ConfigApi; pagina: PaginaAtual; children: ReactNode }) {
  const [versaoDados, setVersaoDados] = useState(0);
  const recarregarDados = useCallback(() => setVersaoDados((v) => v + 1), []);
  const valor = useMemo(
    () => ({ api, pagina, versaoDados, recarregarDados }),
    [api, pagina, versaoDados, recarregarDados],
  );
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function usePaginas(): ContextoPaginas {
  const ctx = useContext(Contexto);
  if (!ctx) throw new Error('usePaginas precisa estar dentro de <ProvedorPaginas>.');
  return ctx;
}
