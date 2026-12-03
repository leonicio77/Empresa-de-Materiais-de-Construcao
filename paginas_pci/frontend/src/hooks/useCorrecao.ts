import { useCallback, useEffect, useState } from 'react';
import { obter } from '../fila/fila';
import type { ItemFila } from '../fila/tipos';

/** `?corrigir=<chave>`: abre o formulário com os dados e erros de um envio da fila. */
export const PARAMETRO_CORRECAO = 'corrigir';

export function lerChaveCorrecao(): string | null {
  return new URLSearchParams(window.location.search).get(PARAMETRO_CORRECAO);
}

export function urlCorrecao(item: ItemFila): string {
  const url = new URL(item.pagina.url, window.location.origin);
  url.searchParams.set(PARAMETRO_CORRECAO, item.chave);
  // Edição: reabre com ?id= para que o formulário entre em modo edição.
  if (item.metodo === 'PUT') {
    const partes = item.url.replace(/\/$/, '').split('/');
    const pk = partes[partes.length - 1];
    if (pk) url.searchParams.set('id', pk);
  }
  return url.pathname + url.search;
}

/**
 * Item da fila a corrigir neste formulário: undefined enquanto carrega,
 * null se não há correção para ele. `encerrar` tira o parâmetro da URL.
 */
export function useCorrecao(submitUrl: string): [ItemFila | null | undefined, () => void] {
  const [item, setItem] = useState<ItemFila | null | undefined>(() => (lerChaveCorrecao() ? undefined : null));

  useEffect(() => {
    const chave = lerChaveCorrecao();
    if (!chave) return;
    let ativo = true;
    obter(chave).then(
      (encontrado) => { if (ativo) setItem(encontrado && encontrado.url === submitUrl ? encontrado : null); },
      () => { if (ativo) setItem(null); },
    );
    return () => { ativo = false; };
  }, [submitUrl]);

  const encerrar = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete(PARAMETRO_CORRECAO);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    setItem(null);
  }, []);

  return [item, encerrar];
}
