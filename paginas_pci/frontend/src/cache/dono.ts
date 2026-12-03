/**
 * Os dados salvos no aparelho (blocos, exibições, opções de formulário)
 * pertencem a um usuário. Ao abrir uma página com outro usuário — ou
 * depois do logout —, eles são apagados antes de qualquer bloco ler o
 * cache: num aparelho compartilhado, ninguém vê os dados do anterior.
 *
 * O usuário vem do cookie `pci_dono` (paginas_pci/dono.py), que o servidor
 * atualiza no login e no logout. Não vem do HTML: aberta offline, a página
 * é o HTML guardado pelo Service Worker, com o usuário de quando foi salva.
 */

const COOKIE_DONO = 'pci_dono';
const CHAVE_DONO = 'pci_cache_dono';
const PREFIXOS_DO_USUARIO = ['pci_bloco_', 'pci_exibicao_', 'pci_opcoes_', 'pci_eu_', 'pci_registro_', 'pci_preparo_'];
/** Preferência de colunas (useColunasVisiveis): não é dado, fica. */
const PREFIXO_PREFERENCIAS = 'pci_exibicao_colunas_';

function lerCookie(nome: string): string {
  for (const parte of document.cookie.split(';')) {
    const [chave, ...valor] = parte.trim().split('=');
    if (chave === nome) return decodeURIComponent(valor.join('='));
  }
  return '';
}

/** FNV-1a: identifica o token sem guardá-lo de novo no aparelho. */
function resumo(texto: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    hash ^= texto.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Usuário do token ("Authorization: Bearer …"), para serviços que só
 * autenticam por token. JWT: o `user_id`/`sub` (estável quando o token é
 * renovado). Token opaco: o próprio token — renová-lo apaga o cache, o
 * que só custa buscar os dados de novo.
 */
function usuarioDoToken(headers: Record<string, string>): string {
  const token = /^Bearer\s+(.+)$/i.exec(headers.Authorization ?? headers.authorization ?? '')?.[1]?.trim();
  if (!token) return '';
  try {
    const payload = token.split('.')[1] ?? '';
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
    const id = claims.user_id ?? claims.sub;
    if (id !== undefined && id !== null) return `jwt:${String(id)}`;
  } catch {
    // Não é JWT.
  }
  return `token:${resumo(token)}`;
}

/** Dono atual: o usuário da sessão (cookie) ou, sem sessão, o do token. "" = anônimo. */
export function donoAtual(authHeaders: Record<string, string>): string {
  try {
    return lerCookie(COOKIE_DONO) || usuarioDoToken(authHeaders);
  } catch {
    return usuarioDoToken(authHeaders);
  }
}

/**
 * Apaga os dados salvos se o dono mudou (ou é desconhecido) e registra o novo.
 * Devolve true quando apagou: quem chama limpa também as páginas com
 * permissão guardadas pelo Service Worker.
 */
export function garantirDonoDoCache(dono: string): boolean {
  try {
    if (localStorage.getItem(CHAVE_DONO) === dono) return false;
    const chaves: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const chave = localStorage.key(i);
      if (chave && !chave.startsWith(PREFIXO_PREFERENCIAS) && PREFIXOS_DO_USUARIO.some((p) => chave.startsWith(p))) {
        chaves.push(chave);
      }
    }
    for (const chave of chaves) localStorage.removeItem(chave);
    localStorage.setItem(CHAVE_DONO, dono);
    return true;
  } catch {
    // Storage bloqueado: também não há cache para vazar.
    return false;
  }
}
