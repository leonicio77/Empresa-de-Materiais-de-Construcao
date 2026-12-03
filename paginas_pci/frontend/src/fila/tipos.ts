/**
 * Fila offline de formulários: cada submit é gravado no IndexedDB antes de
 * ir para a rede e reenviado (pela página e pelo SW) até dar certo.
 * Spec: docs/superpowers/specs/2026-09-29-fila-offline-formularios-design.md
 */

export type EstadoItem = 'pendente' | 'enviando' | 'erro_validacao' | 'erro' | 'requer_login';

/** Estados que precisam de ação do usuário (contador em vermelho). */
export const ESTADOS_COM_PROBLEMA: ReadonlySet<EstadoItem> = new Set(['erro_validacao', 'erro', 'requer_login']);

/** Estados que o esvaziamento tenta de novo sozinho. */
export const ESTADOS_REENVIAVEIS: ReadonlySet<EstadoItem> = new Set(['pendente', 'requer_login']);

/** 400 do serializer DRF: `{campo: [mensagens]}`; inline: `{itens: [{}, {qtd: [...]}]}` ou `{itens: ["..."]}`. */
export type ErrosCampo = Record<string, string | string[] | Record<string, string | string[]>[]>;

export interface ItemFila {
  /** UUID v4 — também é o header Idempotency-Key. */
  chave: string;
  /** submit_url ou registro_url (caminho absoluto, já com o FORCE_SCRIPT_NAME do serviço). */
  url: string;
  /** Endpoint de token CSRF do serviço dono do formulário. */
  csrfUrl: string;
  dados: Record<string, unknown>;
  formulario: { slug: string; nome: string };
  pagina: { url: string; titulo: string };
  estado: EstadoItem;
  tentativas: number;
  /** epoch ms; antes disso o esvaziamento normal não tenta de novo. */
  proximaTentativa: number;
  /** epoch ms em que foi marcado 'enviando' (detecta aba fechada no meio). */
  enviandoDesde?: number;
  erros?: ErrosCampo;
  mensagem?: string;
  criadoEm: number;
  /** Ausente = 'POST' (itens já gravados nos navegadores continuam válidos). */
  metodo?: 'POST' | 'PUT';
  /**
   * Quem enviou (o mesmo valor do cookie `pci_dono` ou do token, ver
   * cache/dono.ts). O item só sai com a sessão desse usuário. Ausente ou ""
   * (itens antigos, página pública sem login): sai com quem estiver logado.
   */
  dono?: string;
}

/** O item pode sair com a sessão de `dono`? */
export function doDono(item: Pick<ItemFila, 'dono'>, dono: string | undefined): boolean {
  return !item.dono || item.dono === dono;
}

export type NovoItem = Pick<ItemFila, 'chave' | 'url' | 'csrfUrl' | 'dados' | 'formulario' | 'pagina'> & { metodo?: ItemFila['metodo'] };
