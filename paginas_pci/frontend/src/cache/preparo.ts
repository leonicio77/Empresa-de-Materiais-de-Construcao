import { useEffect, useState } from 'react';
import { comQuery } from '@pci/exibicao-dados';
import { buscarDadosBloco, type ConfigApi } from '../api';
import { guardarCopiaOffline } from './exibicao';
import { guardarPrimeiraPagina } from './opcoes';
import { preCarregarRegistros, type FormularioPreCarga } from './registro';

/**
 * Preparar o aparelho para usar sem internet: depois do login, com rede,
 * guarda, das páginas offline que o usuário pode abrir (lista em
 * /api/paginas/preparar/): a primeira página de opções dos formulários, a
 * cópia offline de cada exibição (com os registros de edição das linhas) e
 * os dados dos blocos de tabela, KPI, gráfico e lista. Assim tudo abre sem
 * internet sem ter sido visitado antes. As páginas em si são guardadas pelo
 * Service Worker (pré-cache). O estado tem dono
 * (prefixo em PREFIXOS_DO_USUARIO): trocar de usuário prepara de novo.
 */

const CHAVE_ESTADO = 'pci_preparo_estado';
const EVENTO = 'pci-preparo';
export const INTERVALO_PREPARO_MS = 12 * 60 * 60 * 1000;
const SIMULTANEOS = 4;

async function emParalelo(tarefas: (() => Promise<unknown>)[], simultaneos: number): Promise<number> {
  const fila = [...tarefas];
  let feitas = 0;
  const trabalhar = async () => {
    for (let tarefa = fila.shift(); tarefa; tarefa = fila.shift()) {
      try {
        await tarefa();
        feitas += 1;
      } catch {
        // Sem acesso ou sem rede: a tela busca quando abrir.
      }
    }
  };
  await Promise.all(Array.from({ length: simultaneos }, trabalhar));
  return feitas;
}

/**
 * Para cada uma das primeiras linhas, os dados da página de detalhe como ela
 * os pede com ?id= (mesmas chaves do useBlocoDados e da ExibicaoDinamica).
 */
function tarefasDoDetalhe(api: ConfigApi, detalhe: NonNullable<ExibicaoParaPreparar['detalhe']>, ids: string[]) {
  return ids.slice(0, MAX_DETALHES).flatMap((id) => [
    ...detalhe.blocos.map((bloco) => () => buscarDadosBloco(api, bloco.id, new URLSearchParams({ ...bloco.params, id }))),
    ...detalhe.exibicoes.map((url) => () => guardarCopiaOffline(api, comQuery(url, new URLSearchParams({ id })))),
  ]);
}

interface ExibicaoParaPreparar {
  dados_url: string;
  campo_id?: string;
  pre_carregar?: FormularioPreCarga[];
  /** Dados da página que o link da linha abre com ?id=. */
  detalhe?: { blocos: BlocoParaPreparar[]; exibicoes: string[] };
}

interface BlocoParaPreparar {
  id: number;
  params: Record<string, string>;
}

interface RespostaPreparar {
  opcoes?: string[];
  exibicoes?: ExibicaoParaPreparar[];
  blocos?: BlocoParaPreparar[];
}

/** Detalhe (página aberta pelo link da linha) baixado para no máximo isto de linhas por exibição. */
export const MAX_DETALHES = 50;

export interface EstadoPreparo {
  /** Quando terminou a última preparação (epoch ms); 0 = preparando agora. */
  ts: number;
  total: number;
  guardados: number;
}

function lerEstado(): EstadoPreparo | null {
  try {
    const bruto = localStorage.getItem(CHAVE_ESTADO);
    return bruto ? (JSON.parse(bruto) as EstadoPreparo) : null;
  } catch {
    return null;
  }
}

function gravarEstado(estado: EstadoPreparo): void {
  try {
    localStorage.setItem(CHAVE_ESTADO, JSON.stringify(estado));
  } catch {
    // Storage bloqueado: segue sem registro.
  }
  window.dispatchEvent(new Event(EVENTO));
}

/**
 * Prepara o aparelho se a última preparação tem mais de 12 h (ou não houve),
 * ou sempre com `forcar` (botão "Preparar agora" do bloco aparelho).
 * Devolve o estado final, ou null quando não fez nada (sem rede, sem a URL,
 * recente, ou o servidor recusou).
 */
export async function prepararAparelho(
  api: ConfigApi,
  agora = Date.now(),
  { forcar = false }: { forcar?: boolean } = {},
): Promise<EstadoPreparo | null> {
  const url = api.urls.preparar;
  if (!url || !navigator.onLine) return null;
  const anterior = lerEstado();
  if (!forcar && anterior && anterior.ts > 0 && agora - anterior.ts < INTERVALO_PREPARO_MS) return null;

  const headers = api.getAuthHeaders();
  let lista: RespostaPreparar;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, credentials: 'same-origin' });
    if (!res.ok) return null;
    lista = (await res.json()) as RespostaPreparar;
  } catch {
    return null;
  }

  const tarefas: (() => Promise<unknown>)[] = [
    ...(lista.opcoes ?? []).map((endpoint) => () => guardarPrimeiraPagina(endpoint, headers)),
    ...(lista.exibicoes ?? []).map((exibicao) => async () => {
      const copia = await guardarCopiaOffline(api, exibicao.dados_url);
      const { pre_carregar: formularios, detalhe, campo_id: campoId } = exibicao;
      if (!campoId) return;
      const ids = copia.linhas.map((linha) => String(linha[campoId] ?? '')).filter(Boolean);
      // Os registros das primeiras linhas, para editar sem internet (limite em MAX_PRE_CARGA).
      if (formularios?.length) await preCarregarRegistros(formularios, ids, headers);
      if (detalhe) await emParalelo(tarefasDoDetalhe(api, detalhe, ids), SIMULTANEOS);
    }),
    ...(lista.blocos ?? []).map((bloco) => () => buscarDadosBloco(api, bloco.id, new URLSearchParams(bloco.params))),
  ];

  const total = tarefas.length;
  gravarEstado({ ts: 0, total, guardados: anterior?.guardados ?? 0 });
  const guardados = await emParalelo(tarefas, SIMULTANEOS);
  const final = { ts: Date.now(), total, guardados };
  gravarEstado(final);
  return final;
}

/** Estado da preparação, atualizado quando ela começa e termina. */
export function useEstadoPreparo(): EstadoPreparo | null {
  const [estado, setEstado] = useState<EstadoPreparo | null>(lerEstado);
  useEffect(() => {
    const atualizar = () => setEstado(lerEstado());
    window.addEventListener(EVENTO, atualizar);
    return () => window.removeEventListener(EVENTO, atualizar);
  }, []);
  return estado;
}
