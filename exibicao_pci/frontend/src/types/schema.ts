/**
 * Contrato com o backend: exibicao_pci/schema.py (schema embutido na
 * página) e exibicao_pci/consulta.py (resposta de dados). Qualquer
 * mudança lá precisa ser refletida aqui.
 */

/** Formatadores conhecidos (exibicao_pci.models.TIPO_CHOICES). Hosts podem registrar outros. */
export type TipoColuna =
  | 'texto' | 'numero' | 'decimal' | 'moeda' | 'data' | 'datahora' | 'booleano'
  | 'escolha' | 'relacao' | 'email' | 'telefone' | 'cpf' | 'cnpj';

/** Tipo de filtro, definido pelo campo do banco (não pelo formatador). */
export type TipoFiltro = 'texto' | 'numero' | 'data' | 'booleano' | 'escolha';

export type Totalizacao = '' | 'soma' | 'media' | 'min' | 'max' | 'contagem';

export interface OpcaoColuna {
  value: string | number | boolean;
  label: string;
}

export interface ColunaSchema {
  /** Nome do campo; caminhos por FK usam "__" (ex.: "fornecedor__nome"). */
  name: string;
  label: string;
  tipo: TipoColuna | (string & {});
  ordenavel: boolean;
  buscavel: boolean;
  filtravel: boolean;
  /** Presente quando `filtravel`. */
  filtro: TipoFiltro | null;
  totalizar: Totalizacao;
  /** Repassado ao formatador: casas, moeda, prefixo, sufixo, largura… */
  config: Record<string, unknown>;
  /** Só em colunas `escolha` (choices do campo). */
  opcoes: OpcaoColuna[] | null;
}

export interface ExibicaoSchema {
  colunas: ColunaSchema[];
  /** Mostra a caixa de busca. */
  busca: boolean;
  /** Botão de ler QR Code ao lado da busca (precisa do `lerQR` de quem embute). */
  busca_qrcode?: boolean;
  paginacao: number;
  /** "campo" ou "-campo"; "" = pk. */
  ordenacao_padrao: string;
  /** Chave da pk em cada linha (link de edição, key das linhas). */
  campo_id: string;
  exportar: boolean;
}

/** O que o backend embute na página (exibicao_pci.schema.exibicao_para_embutir). */
export interface ExibicaoEmbutida {
  slug: string;
  nome: string;
  schema: ExibicaoSchema;
  dados_url: string;
  /** Só com Exibicao.permite_exportar. */
  exportar_url?: string;
}

export type Linha = Record<string, unknown>;

/** GET <dados_url>. */
export interface RespostaDados {
  linhas: Linha[];
  total: number;
  pagina: number;
  total_paginas: number;
  /** Ordenação efetivamente aplicada ("" = pk). */
  ordenar: string;
  /** Agregações do rodapé, sobre todos os registros filtrados. */
  totais?: Record<string, unknown>;
}

/** Estado da consulta enviado ao servidor. Filtros: "campo", "campo__gte", "campo__lte". */
export interface ParametrosConsulta {
  pagina: number;
  busca: string;
  ordenar: string;
  filtros: Record<string, string>;
}

/**
 * De onde vêm os dados. O padrão é um fetch simples; quem embute (ex.:
 * paginas_pci) injeta uma fonte com cache offline, como o `buscarOpcoes`
 * do DynamicForm.
 */
export interface FonteDados {
  /**
   * Erro com `status` numérico = o servidor respondeu (ex.: 401, 403, 400):
   * os dados salvos saem da tela e o erro aparece. Sem `status` = sem
   * conexão: os dados salvos continuam.
   */
  buscar(url: string, params: ParametrosConsulta, signal: AbortSignal): Promise<RespostaDados>;
  /** Leitura síncrona do que está salvo no aparelho: aparece na hora, a rede atualiza depois. */
  lerSalvos?(url: string, params: ParametrosConsulta): { dados: RespostaDados; salvoEm: number } | null;
  /** GET do CSV com a mesma autenticação de `buscar` (ex.: Bearer). Padrão: fetch com o cookie de sessão. */
  exportar?(url: string): Promise<Response>;
}
