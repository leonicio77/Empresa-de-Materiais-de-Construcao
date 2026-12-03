export interface FKConfig {
  /** GET /api/formularios/<slug>/opcoes/<campo>/ (preenchido pelo backend). */
  endpoint: string;
  labelField: string;
  /** Caminhos (`unidade_medida__sigla`) que cada opção traz em `atributos`: os usados por `mostrarSe.via`. */
  atributos?: string[];
}

export interface FieldOption {
  label: string;
  value: string | number;
  /** Só quando o campo tem `fk.atributos`: valor de cada caminho no registro (texto ou null). */
  atributos?: Record<string, string | null>;
}

/** Árvore da fórmula de um campo calculado (montada pelo backend, formulario_pci/formula.py). */
export type NoFormula =
  | { num: string }
  | { campo: string }
  | { soma: { inline: string; campo: string } }
  | { op: '+' | '-' | '*' | '/'; a: NoFormula; b: NoFormula }
  | { neg: NoFormula };

/**
 * O campo só aparece se `campo` tiver um destes valores (comparação como texto).
 * Com `via`, compara o atributo do registro escolhido na FK `campo` (ex.: `unidade_medida__sigla`).
 */
export interface MostrarSe {
  campo: string;
  valores: (string | number | boolean)[];
  via?: string;
  /** true = mostra quando o valor NÃO está em `valores` (vazio incluído). */
  negar?: boolean;
}

export interface FieldSchema {
  name: string;
  type: string;
  label: string;
  required: boolean;
  options: FieldOption[] | null;
  fk: FKConfig | null;
  config: Record<string, unknown>;
  /** Ausente = sempre visível. Nas linhas de inline, `campo` é da mesma linha. */
  mostrarSe?: MostrarSe;
  /** Presente = campo calculado (só leitura); `config.casas` = casas do arredondamento. */
  formula?: NoFormula;
  readonly?: boolean;
  /** Só leitura: mostra o valor como texto; o servidor ignora o valor enviado. */
  somenteLeitura?: boolean;
  /** `options` veio de `config.opcoes` do campo. */
  opcoesFixas?: boolean;
}

export interface NestedSchema {
  name: string;
  label: string;
  fields: FieldSchema[];
  /** Mínimo de linhas (0 = opcional). */
  min: number;
  /** Máximo de linhas; null = sem limite. */
  max: number | null;
  /** Linhas do registro, sem incluir nem remover. */
  fixas?: boolean;
}

/** Uma tela do formulário em etapas: nomes dos campos e dos blocos inline. */
export interface EtapaSchema {
  titulo: string;
  campos: string[];
  nested: string[];
}

export interface FormSchema {
  fields: FieldSchema[];
  nested?: NestedSchema[];
  /** Vazio ou ausente = uma página só. */
  etapas?: EtapaSchema[];
}

export type SubmitPayload = Record<string, unknown>;

/** Resposta do endpoint de opções. `completo`: a lista inteira veio (dá para filtrar localmente). */
export interface RespostaOpcoes {
  opcoes: FieldOption[];
  completo: boolean;
}

export interface FiltroOpcoes {
  busca?: string;
  /** Só estes valores (para mostrar o rótulo de um valor já escolhido). */
  ids?: string[];
}

/** Busca as opções de um campo FK/M2M. Quem embute o formulário pode trocar (ex.: cache offline). */
export type BuscarOpcoes = (field: FieldSchema, filtro: FiltroOpcoes) => Promise<RespostaOpcoes>;

export type FormMode = 'create' | 'edit';
