import type { ErrosCampo, ItemFila } from './tipos';

/** Resultado de uma tentativa de envio. */
export type Desfecho =
  | { tipo: 'enviado'; resposta: unknown }
  | { tipo: 'erro_validacao'; erros: ErrosCampo }
  | { tipo: 'erro'; mensagem: string }
  | { tipo: 'requer_login'; mensagem: string }
  | { tipo: 'pendente'; mensagem: string };

export type ObterCsrf = (csrfUrl: string) => Promise<string>;

export interface OpcoesEnvio {
  /** Padrão: 15 s. Estourou = sem rede (o servidor pode ter gravado; a idempotência cobre). */
  timeoutMs?: number;
  /** Auth da página (JWT). O SW não tem acesso: envia só com o cookie de sessão. */
  headers?: Record<string, string>;
  csrf?: ObterCsrf;
}

const TIMEOUT_PADRAO_MS = 15_000;
const SEM_CONEXAO: Desfecho = { tipo: 'pendente', mensagem: 'Sem conexão.' };
const STATUS_TEMPORARIOS = new Set([408, 409, 429]);

type Corpo = Record<string, unknown>;

export function classificar(status: number, corpo: Corpo): Desfecho {
  // SWs de apps hospedeiras que respondem POST offline com "enfileirado": não foi enviado.
  if (status >= 200 && status < 300) {
    return corpo.offline && corpo.queued ? SEM_CONEXAO : { tipo: 'enviado', resposta: corpo };
  }
  const mensagem = typeof corpo.erro === 'string' ? corpo.erro : `Erro HTTP ${status}`;
  if (status === 400 && !('erro' in corpo)) return { tipo: 'erro_validacao', erros: corpo as ErrosCampo };
  if (status === 401) return { tipo: 'requer_login', mensagem };
  if (status >= 500 || STATUS_TEMPORARIOS.has(status)) return { tipo: 'pendente', mensagem };
  return { tipo: 'erro', mensagem };
}

/** Token CSRF novo do serviço (GET, nunca do cache). */
export async function buscarCsrf(csrfUrl: string): Promise<string> {
  const res = await fetch(csrfUrl, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`CSRF: HTTP ${res.status}`);
  return ((await res.json()) as { csrf: string }).csrf;
}

/** Um token por serviço durante um esvaziamento. */
export function csrfComCache(obter: ObterCsrf): ObterCsrf {
  const cache = new Map<string, Promise<string>>();
  return (url) => {
    let token = cache.get(url);
    if (!token) {
      token = obter(url);
      cache.set(url, token);
      token.catch(() => cache.delete(url));
    }
    return token;
  };
}

/** Uma tentativa HTTP. Não mexe na fila (ver esvaziar.ts). */
export async function tentarEnvio(item: ItemFila, opcoes: OpcoesEnvio = {}): Promise<Desfecho> {
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), opcoes.timeoutMs ?? TIMEOUT_PADRAO_MS);
  try {
    const csrf = await (opcoes.csrf ?? buscarCsrf)(item.csrfUrl);
    const res = await fetch(item.url, {
      method: item.metodo ?? 'POST',
      credentials: 'same-origin',
      signal: controle.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRFToken': csrf,
        'Idempotency-Key': item.chave,
        ...opcoes.headers,
      },
      body: JSON.stringify(item.dados),
    });
    const corpo = (await res.json().catch(() => ({}))) as Corpo;
    return classificar(res.status, corpo);
  } catch {
    return SEM_CONEXAO;
  } finally {
    clearTimeout(timer);
  }
}
