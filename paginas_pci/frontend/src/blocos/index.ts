import type { ComponentType } from 'react';
import type { BlocoDoTipo, TipoBloco } from '../tipos';
import { ListaCards, Kpi, Registro, Tabela } from './dinamicos';
import { Anoty } from './Anoty';
import { Aparelho } from './Aparelho';
import { Alerta, Card, HtmlRaw, Imagem, Separador, Texto } from './estaticos';
import { Exibicao } from './Exibicao';
import { Extensao } from './Extensao';
import { Formulario } from './Formulario';
import { Grafico } from './Grafico';

/**
 * Um componente por tipo de BlocoConteudo.TIPO_CHOICES (models.py).
 * O tipo mapeado obriga a cobrir todos os tipos da união `Bloco`.
 */
export const COMPONENTES_BLOCO: { [T in TipoBloco]: ComponentType<{ bloco: BlocoDoTipo<T> }> } = {
  texto: Texto,
  imagem: Imagem,
  card: Card,
  alerta: Alerta,
  separador: Separador,
  html_raw: HtmlRaw,
  tabela: Tabela,
  lista_cards: ListaCards,
  kpi: Kpi,
  grafico: Grafico,
  registro: Registro,
  formulario: Formulario,
  exibicao: Exibicao,
  anoty: Anoty,
  extensao: Extensao,
  aparelho: Aparelho,
};
