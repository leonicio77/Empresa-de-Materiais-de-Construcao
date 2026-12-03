import type { ErrosCampo } from './fila/tipos';
import type { UrlsApi } from './tipos';

export interface ConfigApi {
  urls: UrlsApi;
  csrfToken: string;
  getAuthHeaders: () => Record<string, string>;
}

/** Troca o id "0" no fim do template de URL pelo id real do bloco. */
export function resolverUrl(template: string, blocoId: number): string {
  return template.replace(/\/0\/$/, `/${blocoId}/`);
}

/**
 * Parâmetros da URL da página que chegam às buscas de dados: só o `?id=`
 * (página de detalhe aberta pelo link da linha). O datasource ou o filtro
 * da exibição lê `request.GET["id"]`; o cache separa por ele.
 */
export function parametrosDaPagina(): Record<string, string> {
  const id = new URLSearchParams(window.location.search).get('id');
  return id ? { id } : {};
}

const PREFIXO_CACHE = 'pci_bloco_';
/** Sem resposta nesse tempo = sem conexão. */
export const TIMEOUT_DADOS_MS = 30_000;

function chaveCache(blocoId: number, params: URLSearchParams): string {
  return `${PREFIXO_CACHE}${blocoId}_${params.toString()}`;
}

/** Grava `dados` no aparelho com a hora (lido por lerCache). Usado também pelo bloco "exibicao". */
export function gravarCache(chave: string, dados: unknown): void {
  try {
    localStorage.setItem(chave, JSON.stringify({ ts: Date.now(), dados }));
  } catch {
    // Cota excedida ou storage bloqueado: segue sem cache.
  }
}

/** Dados gravados por gravarCache e quando foram salvos, ou null. */
export function lerCache<T>(chave: string): { dados: T; salvoEm: number } | null {
  try {
    const bruto = localStorage.getItem(chave);
    if (!bruto) return null;
    const { ts, dados } = JSON.parse(bruto) as { ts: number; dados: T };
    return { dados, salvoEm: ts };
  } catch {
    // Storage bloqueado ou JSON corrompido: como se não houvesse cache.
    return null;
  }
}

/** Últimos dados salvos do bloco com estes parâmetros, ou null. */
export function lerDadosSalvos<T>(blocoId: number, params: URLSearchParams): { dados: T; salvoEm: number } | null {
  return lerCache<T>(chaveCache(blocoId, params));
}

/** Rede fora, lenta demais ou navegador offline. */
export class ErroSemConexao extends Error {
  constructor() {
    super('Sem conexão.');
  }
}

/**
 * Busca os dados de um bloco dinâmico na rede e grava o cache. O cache é
 * lido à parte (lerDadosSalvos), antes: a tela não espera a rede.
 * Lança ErroApi (resposta de erro do servidor), ErroSemConexao (sem rede ou
 * sem resposta em `timeoutMs`) ou o AbortError do `signal` de fora.
 */
export async function buscarDadosBloco<T>(
  config: ConfigApi,
  blocoId: number,
  params: URLSearchParams,
  signal?: AbortSignal,
  timeoutMs = TIMEOUT_DADOS_MS,
): Promise<T> {
  const query = params.toString();
  const url = resolverUrl(config.urls.dados, blocoId) + (query ? `?${query}` : '');
  return buscarJsonComCache<T>(config, url, chaveCache(blocoId, params), signal, timeoutMs);
}

/**
 * GET JSON com auth e timeout que grava a resposta em `chave`
 * (lida à parte com lerCache). Mesmos erros de buscarDadosBloco; serve
 * também ao bloco "exibicao", cujos dados vêm do exibicao_pci.
 */
export async function buscarJsonComCache<T>(
  config: ConfigApi,
  url: string,
  chave: string,
  signal?: AbortSignal,
  timeoutMs = TIMEOUT_DADOS_MS,
): Promise<T> {
  if (!navigator.onLine) throw new ErroSemConexao();

  const controle = new AbortController();
  const cancelar = () => controle.abort();
  signal?.addEventListener('abort', cancelar);
  const timer = setTimeout(cancelar, timeoutMs);

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', ...config.getAuthHeaders() },
      credentials: 'same-origin',
      signal: controle.signal,
    });
    if (!res.ok) {
      const corpo = (await res.json().catch(() => ({}))) as { erro?: string };
      throw new ErroApi(corpo.erro ?? `Erro HTTP ${res.status}`, res.status);
    }
    const dados = (await res.json()) as T;
    gravarCache(chave, dados);
    return dados;
  } catch (erro) {
    if (signal?.aborted || erro instanceof ErroApi) throw erro;
    throw new ErroSemConexao();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancelar);
  }
}

export class ErroApi extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/**
 * 400 de validação do formulario_pci: erros por campo, no formato do
 * serializer DRF. `fieldErrors` é o formato que o DynamicForm reconhece.
 */
export class ErroValidacao extends ErroApi {
  constructor(message: string, readonly fieldErrors: ErrosCampo) {
    super(message, 400);
  }
}

type RespostaPost = { erro?: string; offline?: boolean; queued?: boolean } & Record<string, unknown>;

/** POST JSON com CSRF e auth; devolve a resposta e o corpo já lido. */
async function postJson(config: ConfigApi, url: string, corpo: unknown): Promise<{ res: Response; json: RespostaPost }> {
  if (!navigator.onLine) {
    throw new Error('Você está offline. Esta ação requer conexão com a internet.');
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-CSRFToken': config.csrfToken,
      ...config.getAuthHeaders(),
    },
    credentials: 'same-origin',
    body: JSON.stringify(corpo),
  });
  const json = (await res.json().catch(() => ({}))) as RespostaPost;
  // Alguns SWs de apps hospedeiras respondem POSTs offline com um 202
  // "enfileirado" que ninguém reenvia. Para o componente, isso é falha.
  if (res.ok && json.offline && json.queued) {
    throw new Error('Sem conexão: os dados não foram enviados. Tente novamente quando a internet voltar.');
  }
  return { res, json };
}

/** POST de uma ação de bloco (botão datasource). */
export async function enviarAcao(
  config: ConfigApi,
  blocoId: number,
  acao: string,
  dados: Record<string, unknown>,
): Promise<unknown> {
  const { res, json } = await postJson(config, resolverUrl(config.urls.acao, blocoId), { acao, dados });
  if (!res.ok) throw new ErroApi(json.erro ?? `Erro HTTP ${res.status}`, res.status);
  return json;
}
