import type { ItemFila } from './tipos';

/**
 * Acesso ao IndexedDB da fila. Sem React nem DOM: roda na página e no
 * Service Worker (build IIFE em fila/sw.ts). Vários serviços PCI na mesma
 * origem compartilham este banco — por isso cada item leva URLs absolutas.
 */

const NOME_BANCO = 'paginas-pci-fila';
const STORE = 'envios';
/** v2: guarda o dono atual do aparelho, para o SW saber de quem são os envios que pode mandar. */
const STORE_ESTADO = 'estado';
const VERSAO_BANCO = 2;
const NOME_CANAL = 'paginas-pci-fila';

let conexao: Promise<IDBDatabase> | null = null;

function abrir(): Promise<IDBDatabase> {
  conexao ??= new Promise<IDBDatabase>((resolve, reject) => {
    const requisicao = indexedDB.open(NOME_BANCO, VERSAO_BANCO);
    requisicao.onupgradeneeded = () => {
      const db = requisicao.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'chave' }).createIndex('por_estado', 'estado');
      }
      if (!db.objectStoreNames.contains(STORE_ESTADO)) db.createObjectStore(STORE_ESTADO, { keyPath: 'id' });
    };
    requisicao.onsuccess = () => {
      const db = requisicao.result;
      db.onclose = () => { conexao = null; };
      db.onversionchange = () => { db.close(); conexao = null; };
      resolve(db);
    };
    requisicao.onerror = () => {
      conexao = null;
      reject(requisicao.error);
    };
  });
  return conexao;
}

/** Uma transação no store; resolve com o resultado da requisição quando ela termina. */
async function executar<T>(
  modo: IDBTransactionMode,
  operar: (store: IDBObjectStore) => IDBRequest<T> | undefined,
  nomeStore = STORE,
): Promise<T | undefined> {
  const db = await abrir();
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(nomeStore, modo);
    const requisicao = operar(tx.objectStore(nomeStore));
    tx.oncomplete = () => resolve(requisicao?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ── Aviso de mudança: ouvintes do mesmo contexto + outras abas e o SW ──

const ouvintes = new Set<() => void>();
let canal: BroadcastChannel | null | undefined;

function obterCanal(): BroadcastChannel | null {
  if (canal === undefined) {
    try {
      canal = new BroadcastChannel(NOME_CANAL);
      // Uma instância não recebe as próprias mensagens: só as de outros contextos.
      canal.onmessage = () => ouvintes.forEach((ouvinte) => ouvinte());
      // No Node (testes), um canal aberto seguraria o processo.
      (canal as unknown as { unref?: () => void }).unref?.();
    } catch {
      canal = null;
    }
  }
  return canal;
}

/** Chama `ouvinte` a cada mudança na fila (desta aba, de outras abas ou do SW). */
export function observar(ouvinte: () => void): () => void {
  obterCanal();
  ouvintes.add(ouvinte);
  return () => { ouvintes.delete(ouvinte); };
}

function avisarMudanca(): void {
  ouvintes.forEach((ouvinte) => ouvinte());
  obterCanal()?.postMessage({ tipo: 'mudou' });
}

// ── Operações ──

export async function gravar(item: ItemFila): Promise<void> {
  await executar('readwrite', (store) => store.put(item));
  avisarMudanca();
}

export async function obter(chave: string): Promise<ItemFila | undefined> {
  return executar<ItemFila>('readonly', (store) => store.get(chave) as IDBRequest<ItemFila>);
}

/** Todos os itens, do mais antigo para o mais novo. */
export async function listar(): Promise<ItemFila[]> {
  const itens = (await executar<ItemFila[]>('readonly', (store) => store.getAll() as IDBRequest<ItemFila[]>)) ?? [];
  return itens.sort((a, b) => a.criadoEm - b.criadoEm);
}

export async function remover(chave: string): Promise<void> {
  await executar('readwrite', (store) => store.delete(chave));
  avisarMudanca();
}

/** Lê e grava na mesma transação. Devolve o item atualizado, ou undefined se ele não existe mais. */
export async function atualizar(chave: string, mudancas: Partial<ItemFila>): Promise<ItemFila | undefined> {
  const db = await abrir();
  const atualizado = await new Promise<ItemFila | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    let novo: ItemFila | undefined;
    const leitura = store.get(chave);
    leitura.onsuccess = () => {
      if (!leitura.result) return;
      novo = { ...(leitura.result as ItemFila), ...mudancas, chave };
      store.put(novo);
    };
    tx.oncomplete = () => resolve(novo);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  if (atualizado) avisarMudanca();
  return atualizado;
}

// ── Dono atual do aparelho ──

/** Na página: o dono definido ao abrir (síncrono, vale antes de o IndexedDB gravar). */
let donoDestaPagina: string | undefined;

/**
 * A página registra quem está usando ao abrir (antes de esvaziar a fila).
 * Fica também no IndexedDB, de onde o SW lê no Background Sync.
 */
export async function definirDono(dono: string): Promise<void> {
  donoDestaPagina = dono;
  await executar('readwrite', (store) => store.put({ id: 'dono', valor: dono }), STORE_ESTADO);
}

/** Dono atual: o desta página, ou o último registrado no aparelho (SW). undefined = desconhecido. */
export async function lerDono(): Promise<string | undefined> {
  if (donoDestaPagina !== undefined) return donoDestaPagina;
  const registro = await executar<{ valor?: string }>(
    'readonly', (store) => store.get('dono') as IDBRequest<{ valor?: string }>, STORE_ESTADO,
  );
  return registro?.valor;
}
