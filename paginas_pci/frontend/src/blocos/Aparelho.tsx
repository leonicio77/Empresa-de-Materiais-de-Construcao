import { useCallback, useEffect, useState } from 'react';
import { prepararAparelho, useEstadoPreparo } from '../cache/preparo';
import { useEu } from '../casca/useEu';
import { Botao, Icone, SpinnerPequeno } from '../componentes/ui';
import { usePaginas } from '../contexto';
import { useResumoFila } from '../hooks/useFila';
import type { BlocoDoTipo } from '../tipos';
import estilos from './blocos.module.css';

/** Mesma chave do sw.js (CHAVE_INDICE): páginas que o usuário do aparelho pode abrir. */
const NOME_INDICE = 'paginas-pci-indice-do-usuario';
const ESPERA_PRECACHE_MS = 4000;

type Paginas = { carregando: true } | { carregando: false; caminhos: string[] | null; faltando: string[] };

/** Páginas do índice do usuário e quais o Service Worker já guardou. null = sem índice (não preparado). */
async function lerPaginas(): Promise<{ caminhos: string[] | null; faltando: string[] }> {
  if (typeof caches === 'undefined' || !navigator.serviceWorker) return { caminhos: null, faltando: [] };
  const registro = await navigator.serviceWorker.getRegistration();
  if (!registro) return { caminhos: null, faltando: [] };
  const indice = await caches.match(new URL(NOME_INDICE, registro.scope).href);
  if (!indice) return { caminhos: null, faltando: [] };
  const caminhos = (await indice.json()) as string[];
  const salvas = await Promise.all(caminhos.map(async (c) => Boolean(await caches.match(c, { ignoreSearch: true }))));
  return { caminhos, faltando: caminhos.filter((_, i) => !salvas[i]) };
}

const dataHora = (ts: number) =>
  new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * Dados do aparelho: o que este aparelho tem para usar sem internet (quem é o
 * dono da cópia, quando foi preparado, páginas salvas e envios na fila) e o
 * botão para preparar de novo. Só lê o que a casca e o SW já guardam.
 */
export function Aparelho(_props: { bloco: BlocoDoTipo<'aparelho'> }) {
  const { api } = usePaginas();
  const eu = useEu(true);
  const preparo = useEstadoPreparo();
  const fila = useResumoFila();
  const [paginas, setPaginas] = useState<Paginas>({ carregando: true });
  const [preparando, setPreparando] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);

  const atualizarPaginas = useCallback(() => {
    lerPaginas().then(
      (r) => setPaginas({ carregando: false, ...r }),
      () => setPaginas({ carregando: false, caminhos: null, faltando: [] }),
    );
  }, []);

  useEffect(() => {
    atualizarPaginas();
    const mudou = () => setOnline(navigator.onLine);
    window.addEventListener('online', mudou);
    window.addEventListener('offline', mudou);
    return () => {
      window.removeEventListener('online', mudou);
      window.removeEventListener('offline', mudou);
    };
  }, [atualizarPaginas]);

  async function prepararAgora() {
    setPreparando(true);
    try {
      navigator.serviceWorker?.controller?.postMessage({ type: 'PAGINAS_PCI_PRECACHE' });
      await prepararAparelho(api, Date.now(), { forcar: true });
      await new Promise((r) => setTimeout(r, ESPERA_PRECACHE_MS));
    } finally {
      setPreparando(false);
      atualizarPaginas();
    }
  }

  const textoPreparo = !preparo
    ? 'Este aparelho ainda não foi preparado para usar sem internet.'
    : preparo.ts === 0
      ? 'Preparando agora…'
      : `Preparado em ${dataHora(preparo.ts)} (${preparo.guardados} de ${preparo.total} itens salvos: listas, tabelas e opções).`;

  return (
    <div className={estilos.aparelho}>
      <ul className={estilos.aparelhoLista}>
        <li>
          <Icone nome="bi-person" /> {eu ? <>Dados salvos de <strong>{eu.nome}</strong></> : 'Nenhum usuário salvo neste aparelho.'}
        </li>
        <li><Icone nome="bi-clock-history" /> {textoPreparo}</li>
        <li>
          <Icone nome="bi-file-earmark-check" />{' '}
          {paginas.carregando
            ? 'Conferindo as páginas salvas…'
            : paginas.caminhos === null
              ? 'As páginas ainda não foram salvas neste aparelho.'
              : `${paginas.caminhos.length - paginas.faltando.length} de ${paginas.caminhos.length} páginas salvas para usar sem internet.`}
        </li>
        <li>
          <Icone nome="bi-cloud-upload" />{' '}
          {fila.total === 0
            ? 'Nenhum envio aguardando.'
            : `${fila.total} envio(s) aguardando${fila.comProblema > 0 ? `, ${fila.comProblema} com problema` : ''}: veja pelo ícone de nuvem no topo.`}
        </li>
      </ul>
      {!paginas.carregando && paginas.faltando.length > 0 && (
        <details className={estilos.aparelhoFaltando}>
          <summary>Páginas que ainda faltam</summary>
          <ul>
            {paginas.faltando.map((c) => <li key={c}>{c}</li>)}
          </ul>
        </details>
      )}
      <Botao variante="primario" onClick={prepararAgora} disabled={!online || preparando}>
        {preparando ? <SpinnerPequeno /> : <Icone nome="bi-arrow-repeat" />}
        Preparar agora
      </Botao>
      {!online && <p className={estilos.aparelhoAviso}>Precisa de internet para preparar.</p>}
    </div>
  );
}
