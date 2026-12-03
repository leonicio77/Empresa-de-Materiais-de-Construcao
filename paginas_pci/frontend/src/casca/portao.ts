import type { Eu } from '../tipos';
import type { EstadoEu } from './useEu';

/**
 * Portão de permissão da página no aparelho. O Service Worker guarda também
 * as páginas com permissão, e o cache é do aparelho, não do usuário: antes
 * de montar qualquer bloco, a casca confere a permissão com a cópia do /eu/
 * do dono atual (apagada quando o usuário muda, ver cache/dono.ts).
 *
 * Não é a segurança: dados e envios são conferidos pelo servidor. O portão
 * só impede que a casca mostre a outro usuário uma página guardada.
 */
export type Portao = 'liberado' | 'aguardando' | 'precisa_internet' | 'copia_vencida' | 'sem_acesso';

const DIA_MS = 24 * 60 * 60 * 1000;

export const MENSAGEM_PORTAO: Record<Exclude<Portao, 'liberado' | 'aguardando'>, string> = {
  precisa_internet: 'Esta página precisa de internet na primeira vez neste aparelho.',
  copia_vencida: 'Faz tempo que este aparelho não confere suas permissões. Conecte-se à internet para abrir esta página.',
  sem_acesso: 'Você não tem acesso a esta página.',
};

export function podeComEu(eu: Eu, permissao: string): boolean {
  return eu.superusuario || eu.permissoes.includes(permissao);
}

/**
 * @param permissao código exigido pela página ("" = qualquer logado)
 * @param offlineDias por quantos dias a cópia vale sem a rede confirmar (0 = sem limite)
 */
export function decidirPortao(
  permissao: string | undefined,
  { eu, salvoEm, rede }: EstadoEu,
  offlineDias: number,
  agora = Date.now(),
): Portao {
  if (!permissao) return 'liberado';
  if (rede === 'respondeu') return eu && podeComEu(eu, permissao) ? 'liberado' : 'sem_acesso';

  const valida = eu !== null && (offlineDias <= 0 || agora - salvoEm <= offlineDias * DIA_MS);
  if (eu && valida && podeComEu(eu, permissao)) return 'liberado';
  if (rede === 'aguardando') return 'aguardando';
  if (!eu) return 'precisa_internet';
  if (!valida) return 'copia_vencida';
  return 'sem_acesso';
}
