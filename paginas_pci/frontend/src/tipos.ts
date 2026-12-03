/**
 * Contrato entre o backend (paginas_pci/serializacao.py) e o frontend.
 * Qualquer mudança nos serializadores precisa ser refletida aqui.
 */

import type { UrlsAnoty, VozAnoty } from '@pci/anoty';
import type { ExibicaoEmbutida } from '@pci/exibicao-dados';
import type { FormSchema } from '@pci/formulario-dinamico';

// ── Tokens de estilo ──

/** Token de PALETA_CORES (models.py) ou um hex (#RGB / #RRGGBB). */
export type Cor =
  | 'azul' | 'verde' | 'amarelo' | 'vermelho' | 'roxo' | 'ciano' | 'rosa' | 'laranja' | 'cinza'
  | `#${string}`;

export type Variante = 'primario' | 'secundario' | 'sucesso' | 'perigo' | 'link';

// ── Página (JSON embutido no shell) ──

export interface DadosPagina {
  aplicacao: Aplicacao;
  pagina: PaginaResumo;
  menus: Menus;
  secoes: Secao[];
  urls: UrlsApi;
  /** PAGINAS_PCI_OFFLINE_DIAS: dias que a cópia das permissões vale offline (0 = sem limite). */
  offline_dias?: number;
}

export interface Aplicacao {
  slug: string;
  nome: string;
  icone: string;
  cor_primaria: string;
  url_inicio: string;
}

export interface PaginaResumo {
  id: number;
  slug: string;
  titulo: string;
  descricao_barra_titulo: string;
  meta_description: string;
  icone: string;
  url: string;
  modo: ModoPagina;
  publica: boolean;
  /** Código exigido para abrir ("" = basta estar logado); a casca confere no aparelho. */
  permissao?: string;
}

/** Templates de URL com o id de bloco "0" no final (ex.: /api/paginas/dados/0/). */
export interface UrlsApi {
  dados: string;
  acao: string;
  /** GET: token CSRF novo (fila offline de formulários). */
  csrf: string;
  /** GET: dados de quem está usando (casca). */
  eu: string;
  /** GET: o que o aparelho baixa para usar sem internet (endpoints de opções). */
  preparar?: string;
}

export interface ItemMenu {
  titulo: string;
  icone: string;
  url: string;
  externo: boolean;
  ativo: boolean;
  /** Codename exigido ("app.view_x"); "" = qualquer usuário. */
  permissao: string;
  fixo_celular: boolean;
}

export interface ItemMenuRaiz extends ItemMenu {
  sub_itens: ItemMenu[];
}

export interface Menu {
  titulo: string;
  itens: ItemMenuRaiz[];
}

export type ModoPagina = 'normal' | 'foco' | 'tela_cheia' | 'impressao';

export interface Menus {
  principal: Menu;
  registrar: Menu;
}

export interface OpcaoContexto {
  rotulo: string;
  url: string;
  ativo: boolean;
}

export interface Contexto {
  rotulo: string;
  opcoes: OpcaoContexto[];
}

/** GET /api/paginas/eu/ */
export interface Eu {
  nome: string;
  /** "Vê tudo": superusuário, ou pci_auth com EXIGIR_PERMISSOES desligado (então `permissoes` vem vazia). */
  superusuario: boolean;
  permissoes: string[];
  contexto: Contexto | null;
  url_sair: string;
}

export interface Secao {
  id: number;
  titulo: string;
  subtitulo: string;
  /** Proporção das colunas: "2-1" → [2, 1]. */
  colunas: number[];
  /** Layout "abas": um bloco por vez, escolhido pelo título dele. */
  abas?: boolean;
  css_classes: string;
  blocos: Bloco[];
}

export interface Acao {
  rotulo: string;
  icone: string;
  tipo_acao: 'link_pagina' | 'link_externo' | 'datasource';
  url: string;
  /** Nome do datasource (só quando tipo_acao === 'datasource'). */
  datasource: string;
  variante: Variante;
  css_classes: string;
}

// ── Blocos: união discriminada por `tipo` ──

export interface ConfigConteudo { conteudo?: string }
export interface ConfigImagem { src?: string; alt?: string; legenda?: string }
export interface ConfigCard { conteudo?: string; icone?: string; cor: Cor }
export interface ConfigAlerta { conteudo?: string; tipo_alerta?: 'info' | 'success' | 'warning' | 'danger' }
export interface ConfigTabela { busca?: boolean; editar?: LinkEditar }
export interface ConfigKpi { icone?: string; cor: Cor; sufixo?: string }
export interface ConfigGrafico { tipo_grafico?: TipoGrafico; altura?: number }

/** Formulário do formulario_pci embutido pelo backend (formulario_pci.schema.formulario_para_embutir). */
export interface FormularioEmbutido {
  slug: string;
  nome: string;
  schema: FormSchema;
  submit_url: string;
  permite_edicao?: boolean;
  /** false = só edita: sem `?id=`, mostra um aviso em vez do formulário vazio. Ausente = true. */
  permite_criacao?: boolean;
  /** Caminho com '__id__' no lugar do pk. O front substitui pelo id real. */
  registro_url?: string;
}

/** Depois de um envio confirmado: abre `url?id=<resposta[campo_id]>` (sem campo_id, só `url`). */
export interface AposSalvar {
  url: string;
  campo_id?: string;
}

export interface ConfigFormulario {
  botao_texto?: string;
  apos_salvar?: AposSalvar;
  /** Campo do mestre que o `?id=` da página preenche (só em formulário sem edição). */
  id_preenche?: string;
  formulario?: FormularioEmbutido;
  /** Configuração inválida ou formulário indisponível (mensagem pronta para exibir). */
  erro?: string;
}

/** Link de cada linha (tabela e exibição): abre `url?id=<linha[campo_id]>`. */
export interface LinkEditar {
  url: string;
  campo_id: string;
  /** Padrão: "Editar" com ícone "bi-pencil". */
  rotulo?: string;
  icone?: string;
  /** Formulários de edição da página de destino: a casca guarda os registros das linhas visíveis. */
  pre_carregar?: { slug: string; registro_url: string }[];
}

export interface ConfigExibicao {
  /** Exibição do exibicao_pci embutida pelo backend (exibicao_pci.schema.exibicao_para_embutir). */
  exibicao?: ExibicaoEmbutida;
  editar?: LinkEditar;
  /** Configuração inválida ou exibição indisponível (mensagem pronta para exibir). */
  erro?: string;
}

/** ANÓTY do anoty_pci embutido pelo backend (anoty_pci.embutir.anoty_para_embutir). */
export interface AnotyEmbutido {
  urls: UrlsAnoty;
  /** Só os fluxos desta aplicação; null = todos os do usuário. */
  aplicacao: string | null;
  /** Ditado por voz (audio_pci instalado); ausente/null = sem o botão de microfone. */
  voz?: VozAnoty | null;
}

export interface ConfigAnoty {
  anoty?: AnotyEmbutido;
  /** Componente não instalado ou página pública (mensagem pronta para exibir). */
  erro?: string;
}

type EmptyConfig = Record<string, never>;

/** Bloco desenhado pela app hospedeira (window.PaginasPCI.blocos[nome]). */
export interface ConfigExtensao {
  nome?: string;
  opcoes?: Record<string, unknown>;
}

interface BlocoBase<T extends string, C> {
  id: number;
  tipo: T;
  titulo: string;
  subtitulo: string;
  css_classes: string;
  /** true quando o bloco busca dados em /api/paginas/dados/<id>/. */
  dinamico: boolean;
  config: C;
  acoes: Acao[];
}

export type Bloco =
  | BlocoBase<'texto', ConfigConteudo>
  | BlocoBase<'imagem', ConfigImagem>
  | BlocoBase<'card', ConfigCard>
  | BlocoBase<'alerta', ConfigAlerta>
  | BlocoBase<'separador', EmptyConfig>
  | BlocoBase<'html_raw', ConfigConteudo>
  | BlocoBase<'tabela', ConfigTabela>
  | BlocoBase<'lista_cards', EmptyConfig>
  | BlocoBase<'kpi', ConfigKpi>
  | BlocoBase<'grafico', ConfigGrafico>
  | BlocoBase<'registro', EmptyConfig>
  | BlocoBase<'formulario', ConfigFormulario>
  | BlocoBase<'exibicao', ConfigExibicao>
  | BlocoBase<'anoty', ConfigAnoty>
  | BlocoBase<'extensao', ConfigExtensao>
  | BlocoBase<'aparelho', EmptyConfig>;

export type TipoBloco = Bloco['tipo'];
export type BlocoDoTipo<T extends TipoBloco> = Extract<Bloco, { tipo: T }>;

// ── Respostas de /api/paginas/dados/<id>/ ──
// Datasources registrados manualmente podem omitir campos: trate como parciais.

export interface DadosTabela {
  dados: Record<string, unknown>[];
  total?: number;
  pagina?: number;
  total_paginas?: number;
  campos?: string[];
  rotulos?: string[];
}

export interface DadosRegistro {
  titulo?: string | null;
  campos?: { rotulo: string; valor: unknown }[];
  acoes?: { rotulo: string; url: string; variante?: string; icone?: string }[];
}

export interface DadosKpi {
  valor: number | null;
}

export type TipoGrafico = 'bar' | 'line' | 'pie' | 'doughnut' | 'polarArea' | 'radar';

export interface DadosGrafico {
  tipo_grafico?: TipoGrafico;
  labels: string[];
  datasets: { label: string; data: number[] }[];
  cores?: string[];
}
