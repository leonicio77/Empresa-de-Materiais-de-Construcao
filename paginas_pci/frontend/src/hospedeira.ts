/**
 * Extensões que a app hospedeira define em `window.PaginasPCI`, no
 * `{% block head_extra %}` do template da casca, antes do script do
 * paginas_pci. Contrato documentado no README ("Extensões da app hospedeira").
 * Nenhuma é obrigatória.
 */
import type { Rotulos } from '@pci/formulario-dinamico';

export type { Rotulos };

/**
 * Um envio de criação que ficou na fila (sem conexão ou sessão expirada).
 * Envio aceito pelo servidor ou recusado (400) não chama o gancho.
 */
export interface EnvioEnfileirado {
  /** Slug do Formulario. */
  formulario: string;
  /** Chave do envio na fila (UUID v4, também enviado como Idempotency-Key). */
  chave: string;
  dados: Record<string, unknown>;
  /** Texto das opções escolhidas (`{setor: "Horta", itens: [{produto: "Alface"}]}`). */
  rotulos: Rotulos;
}

export interface RespostaEnfileirado {
  /** A casca abre este endereço em vez de ficar no formulário. */
  destino_offline?: string;
}

/** O que o bloco `extensao` passa à função da hospedeira. */
export interface ContextoExtensao {
  /** `?id=` da página, ou null. */
  id: string | null;
  /** `configuracao.opcoes` do bloco ({} sem opções). */
  opcoes: Record<string, unknown>;
  notificar: (tipo: 'sucesso' | 'aviso' | 'erro', texto: string) => void;
  getAuthHeaders: () => Record<string, string>;
  /** Navega como os links da casca. */
  irPara: (url: string) => void;
}

/** Desenha o bloco dentro de `elemento`; pode devolver a limpeza (chamada ao sair). */
export type ExtensaoBloco = (elemento: HTMLElement, contexto: ContextoExtensao) => void | (() => void);

export interface OpcoesHospedeira {
  getAuthHeaders?: () => Record<string, string>;
  aoEnfileirar?: (envio: EnvioEnfileirado) => RespostaEnfileirado | void | Promise<RespostaEnfileirado | void>;
  blocos?: Record<string, ExtensaoBloco>;
}

declare global {
  interface Window {
    PaginasPCI?: OpcoesHospedeira;
  }
}

export function hospedeira(): OpcoesHospedeira {
  return window.PaginasPCI ?? {};
}

/**
 * Chama `aoEnfileirar` da hospedeira e devolve o `destino_offline`, ou null.
 * Um erro da hospedeira não pode perder o envio (já está na fila): vira log.
 */
export async function avisarEnfileirado(
  envio: Omit<EnvioEnfileirado, 'rotulos'>,
  rotulos: () => Promise<Rotulos>,
): Promise<string | null> {
  const gancho = hospedeira().aoEnfileirar;
  if (!gancho) return null;
  try {
    const resposta = await gancho({ ...envio, rotulos: await rotulos() });
    const destino = resposta && typeof resposta === 'object' ? resposta.destino_offline : undefined;
    return typeof destino === 'string' && destino ? destino : null;
  } catch (erro) {
    console.error('paginas_pci: erro em PaginasPCI.aoEnfileirar', erro);
    return null;
  }
}
