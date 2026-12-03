import { atualizar, lerDono, listar, remover } from './armazenamento';
import { buscarCsrf, csrfComCache, tentarEnvio, type Desfecho, type OpcoesEnvio } from './envio';
import { ESTADOS_REENVIAVEIS, doDono, type ItemFila } from './tipos';

const ESPERA_BASE_MS = 5_000;
const ESPERA_MAX_MS = 5 * 60_000;
/** Um item 'enviando' há mais que isso ficou para trás (aba fechada no meio do envio). */
const ENVIANDO_EXPIRA_MS = 60_000;
const NOME_LOCK = 'paginas-pci-fila';

export function proximaEspera(tentativas: number): number {
  return Math.min(ESPERA_BASE_MS * 2 ** tentativas, ESPERA_MAX_MS);
}

async function aplicarDesfecho(item: ItemFila, desfecho: Desfecho): Promise<void> {
  const base = { enviandoDesde: undefined };
  switch (desfecho.tipo) {
    case 'enviado':
      await remover(item.chave);
      return;
    case 'erro_validacao':
      await atualizar(item.chave, { ...base, estado: 'erro_validacao', erros: desfecho.erros, mensagem: 'Verifique os campos destacados.' });
      return;
    case 'erro':
      await atualizar(item.chave, { ...base, estado: 'erro', mensagem: desfecho.mensagem });
      return;
    case 'requer_login':
    case 'pendente':
      await atualizar(item.chave, {
        ...base,
        estado: desfecho.tipo,
        mensagem: desfecho.mensagem,
        tentativas: item.tentativas + 1,
        proximaTentativa: Date.now() + proximaEspera(item.tentativas),
      });
  }
}

/** Uma tentativa para um item, gravando o estado antes e depois. null = o item não existe mais. */
export async function enviarItem(chave: string, opcoes: OpcoesEnvio = {}): Promise<Desfecho | null> {
  const item = await atualizar(chave, { estado: 'enviando', enviandoDesde: Date.now() });
  if (!item) return null;
  const desfecho = await tentarEnvio(item, opcoes);
  await aplicarDesfecho(item, desfecho);
  return desfecho;
}

/** Uma aba ou o SW por vez. Sem Web Locks, segue sem lock: a idempotência evita duplicatas. */
async function comLock<T>(fn: () => Promise<T>): Promise<T | null> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (!locks) return fn();
  return locks.request(NOME_LOCK, { ifAvailable: true }, (lock) => (lock ? fn() : null));
}

function elegivel(item: ItemFila, agora: number, ignorarEspera: boolean): boolean {
  if (item.estado === 'enviando') return agora - (item.enviandoDesde ?? 0) > ENVIANDO_EXPIRA_MS;
  return ESTADOS_REENVIAVEIS.has(item.estado) && (ignorarEspera || item.proximaTentativa <= agora);
}

export interface OpcoesEsvaziar extends OpcoesEnvio {
  /** Ao carregar a página, ao voltar a conexão e no "Tentar agora". */
  ignorarEspera?: boolean;
  /**
   * Quem está logado (SW: lido do cookie `pci_dono`). Ausente: o dono
   * registrado pela página (lerDono). Só saem os itens desse dono e os sem dono.
   */
  dono?: string;
}

export interface ResultadoEsvaziar {
  enviados: number;
  restantes: number;
  /** Itens que ainda vão ser tentados sozinhos (pendente/requer_login/enviando). */
  pendentes: number;
}

async function resumo(enviados: number, dono: string | undefined): Promise<ResultadoEsvaziar> {
  const itens = (await listar()).filter((i) => doDono(i, dono));
  return {
    enviados,
    restantes: itens.length,
    pendentes: itens.filter((i) => i.estado === 'enviando' || ESTADOS_REENVIAVEIS.has(i.estado)).length,
  };
}

export async function esvaziar(opcoes: OpcoesEsvaziar = {}): Promise<ResultadoEsvaziar> {
  // Envio feito por outro usuário do aparelho nunca sai com a sessão de quem está logado.
  const dono = opcoes.dono ?? (await lerDono().catch(() => undefined));
  const resultado = await comLock(async () => {
    const csrf = csrfComCache(opcoes.csrf ?? buscarCsrf);
    const agora = Date.now();
    let enviados = 0;
    for (const item of await listar()) {
      if (!doDono(item, dono) || !elegivel(item, agora, opcoes.ignorarEspera ?? false)) continue;
      const desfecho = await enviarItem(item.chave, { ...opcoes, csrf });
      if (desfecho?.tipo === 'enviado') enviados++;
      // Sem rede, não adianta tentar os outros agora.
      else if (desfecho?.tipo === 'pendente') break;
    }
    return resumo(enviados, dono);
  });
  return resultado ?? resumo(0, dono);
}
