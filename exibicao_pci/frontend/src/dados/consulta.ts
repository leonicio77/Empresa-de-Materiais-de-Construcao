import type { FonteDados, ParametrosConsulta, RespostaDados } from '../types/schema';

const PREFIXO_FILTRO = 'f.';

function filtrosNaQuery(query: URLSearchParams, filtros: Record<string, string>): void {
  // Ordem estável: a query também é chave de cache.
  for (const chave of Object.keys(filtros).sort()) {
    const valor = filtros[chave]?.trim();
    if (valor) query.set(PREFIXO_FILTRO + chave, valor);
  }
}

/** Query da consulta de dados (?pagina=&busca=&ordenar=&f.campo=…), sempre na mesma ordem. */
export function paramsParaQuery(params: ParametrosConsulta): URLSearchParams {
  const query = new URLSearchParams({ pagina: String(params.pagina) });
  if (params.busca) query.set('busca', params.busca);
  if (params.ordenar) query.set('ordenar', params.ordenar);
  filtrosNaQuery(query, params.filtros);
  return query;
}

/** Query da exportação: a da tela sem paginação, mais as colunas visíveis. */
export function paramsParaExportacao(params: ParametrosConsulta, colunas: string[]): URLSearchParams {
  const query = paramsParaQuery(params);
  query.delete('pagina');
  if (colunas.length) query.set('colunas', colunas.join(','));
  return query;
}

export function comQuery(url: string, query: URLSearchParams): string {
  const texto = query.toString();
  return texto ? `${url}${url.includes('?') ? '&' : '?'}${texto}` : url;
}

/** O servidor respondeu com erro (o useExibicao não troca isso pelos dados salvos). */
export class ErroHttp extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Padrão: GET com o cookie de sessão, sem cache. */
export const fontePadrao: FonteDados = {
  async buscar(url, params, signal) {
    const res = await fetch(comQuery(url, paramsParaQuery(params)), {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) {
      const corpo = (await res.json().catch(() => ({}))) as { erro?: string };
      throw new ErroHttp(corpo.erro ?? `Falha ao carregar os dados (${res.status}).`, res.status);
    }
    return (await res.json()) as RespostaDados;
  },
  exportar(url) {
    return fetch(url, { credentials: 'same-origin', headers: { Accept: 'text/csv' } });
  },
};

/** O erro veio de uma resposta do servidor (tem `status`), não da falta de rede. */
export function ehErroDoServidor(erro: unknown): boolean {
  return typeof (erro as { status?: unknown } | null)?.status === 'number';
}

const MENSAGEM_SEM_CONEXAO_EXPORTAR = 'Sem conexão: não foi possível exportar.';

/**
 * Baixa o CSV pela fonte (com a autenticação dela) e entrega como arquivo.
 * Um <a href download> só levaria o cookie: com Bearer o usuário baixaria
 * o JSON do 401. Erro do servidor vira exceção com a mensagem dele.
 */
export async function baixarCsv(fonte: FonteDados, url: string): Promise<void> {
  let res: Response;
  try {
    res = await (fonte.exportar ?? fontePadrao.exportar!)(url);
  } catch (erro) {
    if (ehErroDoServidor(erro)) throw erro;
    throw new Error(MENSAGEM_SEM_CONEXAO_EXPORTAR);
  }
  if (!res.ok) {
    const corpo = (await res.json().catch(() => ({}))) as { erro?: string };
    throw new ErroHttp(corpo.erro ?? `Falha ao exportar (${res.status}).`, res.status);
  }
  const blob = await res.blob();
  const nome = /filename="?([^";]+)"?/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'dados.csv';
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}
