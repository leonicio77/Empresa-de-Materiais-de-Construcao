import { buscarCsrf, classificar, type Desfecho } from './envio';

/**
 * Formulário com campo `arquivo`: vai direto ao servidor, em multipart, e
 * nunca entra na fila offline (a fila guarda JSON no IndexedDB, não arquivos).
 * Formato combinado com o formulario_pci: valores em JSON na parte `_dados`
 * e cada arquivo na parte com o nome do campo.
 */
export const PRECISA_INTERNET = 'Este envio precisa de internet. Conecte-se e tente de novo.';

const TIMEOUT_MS = 120_000;

/** Algum valor do primeiro nível é um File? */
export function temArquivo(dados: Record<string, unknown>): boolean {
  return Object.values(dados).some((valor) => typeof File !== 'undefined' && valor instanceof File);
}

export async function enviarComArquivos(
  url: string,
  csrfUrl: string,
  dados: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<Desfecho> {
  const valores: Record<string, unknown> = {};
  const corpo = new FormData();
  for (const [nome, valor] of Object.entries(dados)) {
    if (valor instanceof File) corpo.append(nome, valor, valor.name);
    else valores[nome] = valor;
  }
  corpo.append('_dados', JSON.stringify(valores));

  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), TIMEOUT_MS);
  try {
    const csrf = await buscarCsrf(csrfUrl);
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      signal: controle.signal,
      headers: { Accept: 'application/json', 'X-CSRFToken': csrf, ...headers },
      body: corpo,
    });
    return classificar(res.status, (await res.json().catch(() => ({}))) as Record<string, unknown>);
  } catch {
    return { tipo: 'pendente', mensagem: 'Sem conexão.' };
  } finally {
    clearTimeout(timer);
  }
}

/** Mensagem para a pessoa quando o envio com arquivo não entrou (validação é tratada à parte). */
export function erroDoEnvioComArquivo(desfecho: Exclude<Desfecho, { tipo: 'enviado' } | { tipo: 'erro_validacao' }>): string {
  switch (desfecho.tipo) {
    case 'pendente':
      return PRECISA_INTERNET;
    case 'requer_login':
      return 'Sua sessão expirou. Entre de novo e envie outra vez.';
    default:
      return desfecho.mensagem;
  }
}
