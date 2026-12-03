import type { BuscarOpcoes, FieldOption, FiltroOpcoes, RespostaOpcoes } from '@pci/formulario-dinamico';

/**
 * Opções dos campos FK/M2M com cache offline (localStorage), injetadas no
 * DynamicForm. Primeira página (sem busca): o que está guardado responde na
 * hora e a rede atualiza em segundo plano. Com busca/ids: rede primeiro; sem
 * rede, filtra localmente a lista guardada e as opções já vistas.
 */

const PREFIXO = 'pci_opcoes_';
const PREFIXO_VISTOS = 'pci_opcoes_vistos_';
const MAX_VISTOS = 500;
const MAX_RESULTADOS_LOCAIS = 50;
export const TIMEOUT_OPCOES_MS = 10_000;

interface ListaGuardada extends RespostaOpcoes {
  ts: number;
}

function ler<T>(chave: string): T | null {
  try {
    const bruto = localStorage.getItem(chave);
    return bruto ? (JSON.parse(bruto) as T) : null;
  } catch {
    return null;
  }
}

function gravar(chave: string, valor: unknown): void {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    // Cota excedida ou storage bloqueado: segue sem cache.
  }
}

/** Para comparar rótulos sem acento nem caixa. */
function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function semRepetidos(opcoes: FieldOption[]): FieldOption[] {
  const porValor = new Map<string, FieldOption>();
  for (const opcao of opcoes) if (!porValor.has(String(opcao.value))) porValor.set(String(opcao.value), opcao);
  return [...porValor.values()];
}

function lembrarVistas(endpoint: string, opcoes: FieldOption[]): void {
  if (opcoes.length === 0) return;
  const vistas = ler<FieldOption[]>(PREFIXO_VISTOS + endpoint) ?? [];
  gravar(PREFIXO_VISTOS + endpoint, semRepetidos([...opcoes, ...vistas]).slice(0, MAX_VISTOS));
}

function filtrarLocal(endpoint: string, filtro: FiltroOpcoes): RespostaOpcoes | null {
  const guardada = ler<ListaGuardada>(PREFIXO + endpoint);
  const vistas = ler<FieldOption[]>(PREFIXO_VISTOS + endpoint) ?? [];
  // A vista é a resposta mais recente da opção (ex.: lista guardada antes de ela trazer `atributos`).
  const vistaPorValor = new Map(vistas.map((o) => [String(o.value), o]));
  const lista = (guardada?.opcoes ?? []).map((o) => vistaPorValor.get(String(o.value)) ?? o);
  let opcoes = semRepetidos([...lista, ...vistas]);
  if (opcoes.length === 0) return null;
  if (filtro.ids?.length) opcoes = opcoes.filter((o) => filtro.ids!.includes(String(o.value)));
  const busca = filtro.busca?.trim();
  if (busca) {
    const alvo = normalizar(busca);
    opcoes = opcoes.filter((o) => normalizar(o.label).includes(alvo) || String(o.value) === busca);
  }
  return { opcoes: opcoes.slice(0, MAX_RESULTADOS_LOCAIS), completo: false };
}

function urlDe(endpoint: string, filtro: FiltroOpcoes): string {
  const parametros = new URLSearchParams();
  if (filtro.busca) parametros.set('busca', filtro.busca);
  if (filtro.ids?.length) parametros.set('ids', filtro.ids.join(','));
  const query = parametros.toString();
  return endpoint + (query ? `?${query}` : '');
}

/** Pedidos iguais ao mesmo tempo (vários campos/abas do mesmo formulário) compartilham a requisição. */
const emAndamento = new Map<string, Promise<RespostaOpcoes>>();

function daRede(url: string, headers: Record<string, string>, timeoutMs: number): Promise<RespostaOpcoes> {
  const existente = emAndamento.get(url);
  if (existente) return existente;

  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), timeoutMs);
  const pedido = fetch(url, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json', ...headers },
    signal: controle.signal,
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`Falha ao carregar opções (${res.status})`);
      return (await res.json()) as RespostaOpcoes;
    })
    .finally(() => {
      clearTimeout(timer);
      emAndamento.delete(url);
    });
  emAndamento.set(url, pedido);
  return pedido;
}

/**
 * Guarda a primeira página de opções de `endpoint` (o que o formulário mostra
 * ao abrir), sem esperar o formulário ser aberto: preparação para usar sem
 * internet (cache/preparo.ts).
 */
export async function guardarPrimeiraPagina(
  endpoint: string,
  headers: Record<string, string>,
  timeoutMs = TIMEOUT_OPCOES_MS,
): Promise<void> {
  const resposta = await daRede(endpoint, headers, timeoutMs);
  gravar(PREFIXO + endpoint, { ts: Date.now(), ...resposta } satisfies ListaGuardada);
  lembrarVistas(endpoint, resposta.opcoes);
}

export function criarBuscarOpcoes(
  getAuthHeaders: () => Record<string, string>,
  timeoutMs = TIMEOUT_OPCOES_MS,
): BuscarOpcoes {
  return async (field, filtro) => {
    const endpoint = field.fk!.endpoint;
    const primeiraPagina = !filtro.busca && !filtro.ids?.length;

    const atualizar = async (): Promise<RespostaOpcoes> => {
      if (!navigator.onLine) throw new Error('Sem conexão.');
      const resposta = await daRede(urlDe(endpoint, filtro), getAuthHeaders(), timeoutMs);
      if (primeiraPagina) gravar(PREFIXO + endpoint, { ts: Date.now(), ...resposta } satisfies ListaGuardada);
      lembrarVistas(endpoint, resposta.opcoes);
      return resposta;
    };

    if (primeiraPagina) {
      const guardada = ler<ListaGuardada>(PREFIXO + endpoint);
      if (guardada) {
        atualizar().catch(() => {});
        return { opcoes: guardada.opcoes, completo: guardada.completo };
      }
    }

    try {
      return await atualizar();
    } catch (erro) {
      const local = filtrarLocal(endpoint, filtro);
      if (local) return local;
      throw erro;
    }
  };
}
