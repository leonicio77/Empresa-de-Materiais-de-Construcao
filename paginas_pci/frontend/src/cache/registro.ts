import { gravarCache, lerCache } from '../api';

/**
 * Registro aberto em modo edição (?id=) guardado no aparelho, com dono (o
 * prefixo está em PREFIXOS_DO_USUARIO, cache/dono.ts): sem internet, o
 * formulário abre com a última cópia, e o envio vai para a fila como
 * qualquer outro. O servidor valida tudo quando o envio chega.
 */

const PREFIXO = 'pci_registro_';
export const TIMEOUT_REGISTRO_MS = 15_000;
/** Pré-carga: no máximo isto por lista, e não repete o que tem menos de 1 h. */
export const MAX_PRE_CARGA = 25;
const VALIDADE_PRE_CARGA_MS = 60 * 60 * 1000;
const PRE_CARGA_SIMULTANEA = 4;

/**
 * Respostas que valem como "sem conexão": proxy ou servidor fora, e o 503 que
 * o Service Worker da app devolve quando a rede falha (Wi-Fi sem internet, em
 * que o navegador continua dizendo que está online).
 */
const SERVIDOR_FORA = [502, 503, 504];

export const SEM_CONEXAO_SEM_REGISTRO ='Sem conexão e sem cópia deste registro no aparelho.';

export function chaveRegistro(slug: string, id: string): string {
  return `${PREFIXO}${slug}_${id}`;
}

export function urlDoRegistro(registroUrl: string, id: string): string {
  return registroUrl.replace('__id__', encodeURIComponent(id));
}

/** Erro do servidor ao buscar o registro (401/403/404…): a cópia não vale mais. */
export class ErroRegistro extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function apagar(chave: string): void {
  try {
    localStorage.removeItem(chave);
  } catch {
    // Storage bloqueado: nada salvo.
  }
}

async function buscarNaRede(url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const controle = new AbortController();
  const cancelar = () => controle.abort();
  signal?.addEventListener('abort', cancelar);
  const timer = setTimeout(cancelar, TIMEOUT_REGISTRO_MS);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, credentials: 'same-origin', signal: controle.signal });
    if (!res.ok) {
      const corpo = (await res.json().catch(() => ({}))) as { erro?: string };
      if (res.status === 401) throw new ErroRegistro('Autenticação necessária para editar.', 401);
      if (res.status === 403) throw new ErroRegistro(corpo.erro ?? 'Este formulário não permite edição.', 403);
      if (res.status === 404) throw new ErroRegistro('Registro não encontrado.', 404);
      throw new ErroRegistro(corpo.erro ?? `Erro HTTP ${res.status}`, res.status);
    }
    return (await res.json()) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancelar);
  }
}

/**
 * Registro para o formulário de edição: rede primeiro (e guarda a cópia);
 * sem rede, a cópia guardada com a hora em que foi salva. Erro do servidor
 * apaga a cópia e é lançado; sem rede e sem cópia, lança SEM_CONEXAO_SEM_REGISTRO.
 */
export async function buscarRegistroComCopia(
  registroUrl: string,
  slug: string,
  id: string,
  headers: Record<string, string>,
): Promise<{ dados: Record<string, unknown>; salvoEm: number | null }> {
  const chave = chaveRegistro(slug, id);
  if (navigator.onLine) {
    try {
      const dados = await buscarNaRede(urlDoRegistro(registroUrl, id), headers);
      gravarCache(chave, dados);
      return { dados, salvoEm: null };
    } catch (erro) {
      if (erro instanceof ErroRegistro && !SERVIDOR_FORA.includes(erro.status)) {
        if ([401, 403, 404].includes(erro.status)) apagar(chave);
        throw erro;
      }
      // Sem rede, sem resposta a tempo ou servidor fora: tenta a cópia.
    }
  }
  const copia = lerCache<Record<string, unknown>>(chave);
  if (copia) return { dados: copia.dados, salvoEm: copia.salvoEm };
  throw new Error(SEM_CONEXAO_SEM_REGISTRO);
}

export interface FormularioPreCarga {
  slug: string;
  registro_url: string;
}

/**
 * Guarda no aparelho os registros destes ids (linhas visíveis de uma lista
 * com link para uma página de edição offline). Só com rede, até MAX_PRE_CARGA,
 * pulando cópias com menos de 1 h. Erros são ignorados: é só preparação.
 */
export async function preCarregarRegistros(
  formularios: FormularioPreCarga[],
  ids: string[],
  headers: Record<string, string>,
  agora = Date.now(),
): Promise<number> {
  if (!navigator.onLine || formularios.length === 0) return 0;
  const pendentes: { chave: string; url: string }[] = [];
  for (const id of [...new Set(ids.filter(Boolean))]) {
    for (const f of formularios) {
      const chave = chaveRegistro(f.slug, id);
      const copia = lerCache(chave);
      if (copia && agora - copia.salvoEm < VALIDADE_PRE_CARGA_MS) continue;
      pendentes.push({ chave, url: urlDoRegistro(f.registro_url, id) });
    }
  }
  const fila = pendentes.slice(0, MAX_PRE_CARGA);
  let guardados = 0;
  const trabalhar = async () => {
    for (let item = fila.shift(); item; item = fila.shift()) {
      try {
        gravarCache(item.chave, await buscarNaRede(item.url, headers));
        guardados += 1;
      } catch {
        // Sem acesso, apagado ou sem rede: fica sem cópia.
      }
    }
  };
  await Promise.all(Array.from({ length: PRE_CARGA_SIMULTANEA }, trabalhar));
  return guardados;
}
