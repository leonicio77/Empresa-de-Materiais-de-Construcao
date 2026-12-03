import { useEffect, useState } from 'react';

/** `valor` depois de `atrasoMs` sem mudar. */
export function useDebounce<T>(valor: T, atrasoMs: number): T {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const id = window.setTimeout(() => setAtrasado(valor), atrasoMs);
    return () => window.clearTimeout(id);
  }, [valor, atrasoMs]);
  return atrasado;
}
