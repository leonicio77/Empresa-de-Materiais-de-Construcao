import { atualizar, gravar, lerDono, listar, remover } from './armazenamento';
import { ESTADOS_COM_PROBLEMA, doDono, type ItemFila, type NovoItem } from './tipos';

export { definirDono, listar, obter, observar } from './armazenamento';

const TAG_SYNC = 'paginas-pci-fila';

/**
 * UUID v4. `crypto.randomUUID` só existe em contexto seguro (HTTPS/localhost);
 * em HTTP na rede local, cai para `getRandomValues`, que existe em qualquer contexto.
 */
export function novaChave(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Pede ao SW um Background Sync (só Chromium; nos outros a página esvazia a fila). */
function pedirSync(): void {
  navigator.serviceWorker?.ready
    .then((registro) => (registro as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } })
      .sync?.register(TAG_SYNC))
    .catch(() => {});
}

export async function enfileirar(novo: NovoItem): Promise<ItemFila> {
  const item: ItemFila = {
    ...novo, estado: 'pendente', tentativas: 0, proximaTentativa: 0, criadoEm: Date.now(), metodo: novo.metodo,
    dono: await lerDono().catch(() => undefined),
  };
  await gravar(item);
  pedirSync();
  return item;
}

/** "Corrigir": dados novos, volta a 'pendente' e zera as tentativas. */
export async function substituir(chave: string, dados: Record<string, unknown>): Promise<ItemFila | undefined> {
  const item = await atualizar(chave, {
    dados, estado: 'pendente', tentativas: 0, proximaTentativa: 0, erros: undefined, mensagem: undefined,
  });
  if (item) pedirSync();
  return item;
}

export const descartar = remover;

/**
 * Itens de quem está usando e quantos são de outros usuários do aparelho
 * (esses ficam esperando o dono entrar; os dados não aparecem para os outros).
 */
export async function listarDoDono(): Promise<{ itens: ItemFila[]; deOutros: number }> {
  const [todos, dono] = await Promise.all([listar(), lerDono()]);
  const itens = todos.filter((i) => doDono(i, dono));
  return { itens, deOutros: todos.length - itens.length };
}

export async function contar(): Promise<{ total: number; comProblema: number }> {
  const { itens } = await listarDoDono();
  return { total: itens.length, comProblema: itens.filter((i) => ESTADOS_COM_PROBLEMA.has(i.estado)).length };
}
