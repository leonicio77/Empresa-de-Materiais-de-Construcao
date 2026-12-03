import { useEffect, useState } from 'react';
import { usePaginas } from '../contexto';
import { esvaziar } from '../fila/esvaziar';
import { contar, observar } from '../fila/fila';

const INTERVALO_MS = 30_000;

/**
 * A página esvazia a fila: ao carregar e quando a conexão volta (ignorando
 * a espera entre tentativas) e a cada 30 s com a aba visível. O SW também
 * esvazia, via Background Sync (só Chromium); o lock evita envios em dobro.
 */
export function useSincronizarFila(): void {
  const { api } = usePaginas();

  useEffect(() => {
    const tentar = (ignorarEspera: boolean) => {
      if (!navigator.onLine) return;
      esvaziar({ headers: api.getAuthHeaders(), ignorarEspera }).catch(() => {});
    };
    const aoFicarOnline = () => tentar(true);

    tentar(true);
    window.addEventListener('online', aoFicarOnline);
    const intervalo = window.setInterval(() => {
      if (document.visibilityState === 'visible') tentar(false);
    }, INTERVALO_MS);

    return () => {
      window.removeEventListener('online', aoFicarOnline);
      window.clearInterval(intervalo);
    };
  }, [api]);
}

export interface ResumoFila {
  total: number;
  comProblema: number;
}

/** Contagem da fila, atualizada a cada mudança (desta aba, de outras e do SW). */
export function useResumoFila(): ResumoFila {
  const [resumo, setResumo] = useState<ResumoFila>({ total: 0, comProblema: 0 });

  useEffect(() => {
    let ativo = true;
    const atualizar = () => {
      contar().then((r) => { if (ativo) setResumo(r); }, () => {});
    };
    atualizar();
    const parar = observar(atualizar);
    return () => {
      ativo = false;
      parar();
    };
  }, []);

  return resumo;
}
