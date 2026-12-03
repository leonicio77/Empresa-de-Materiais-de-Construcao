import type { ReactNode } from 'react';
import { formatarData, formatarDataHora } from '../formatadores/datas';
import { formatarCnpj, formatarCpf, formatarTelefone } from '../formatadores/documentos';
import { formatarDecimal, formatarMoeda, formatarNumero } from '../formatadores/numeros';
import type { ColunaSchema } from '../types/schema';

/** Recebe um valor não vazio (null/undefined/"" já viram "—" antes). */
export type Formatador = (valor: unknown, coluna: ColunaSchema) => ReactNode;

function casas(coluna: ColunaSchema): number | undefined {
  const valor = coluna.config.casas;
  return typeof valor === 'number' ? valor : undefined;
}

function texto(valor: unknown): string {
  return typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
}

/**
 * Um formatador por ColunaSchema.tipo (exibicao_pci.models.TIPO_CHOICES),
 * paralelo ao fieldRegistry do formulario_pci. O host pode registrar
 * tipos novos ou trocar os existentes. Tipo desconhecido usa `texto`.
 */
export const formatadorRegistry: Record<string, Formatador> = {
  texto,
  numero: (valor, coluna) => formatarNumero(valor, casas(coluna)),
  decimal: (valor, coluna) => formatarDecimal(valor, casas(coluna), coluna.config.casas_fixas === true),
  moeda: (valor, coluna) => formatarMoeda(valor, typeof coluna.config.moeda === 'string' ? coluna.config.moeda : 'BRL'),
  data: formatarData,
  datahora: formatarDataHora,
  booleano: (valor) =>
    valor === true || valor === 'true' ? (
      <span className="pci-exibicao-sim">Sim</span>
    ) : (
      <span className="pci-exibicao-nao">Não</span>
    ),
  escolha: texto,
  relacao: texto,
  email: (valor) => <a href={`mailto:${String(valor)}`}>{String(valor)}</a>,
  telefone: formatarTelefone,
  cpf: formatarCpf,
  cnpj: formatarCnpj,
};

export function vazio(valor: unknown): boolean {
  return valor === null || valor === undefined || valor === '';
}

/** Célula formatada: "—" para vazio, `config.prefixo`/`config.sufixo` em volta do valor. */
export function formatarValor(valor: unknown, coluna: ColunaSchema): ReactNode {
  if (vazio(valor)) return <span className="pci-exibicao-nulo" aria-label="vazio">—</span>;
  const formatar = formatadorRegistry[coluna.tipo] ?? texto;
  const { prefixo, sufixo } = coluna.config;
  return (
    <>
      {typeof prefixo === 'string' && prefixo}
      {formatar(valor, coluna)}
      {typeof sufixo === 'string' && sufixo}
    </>
  );
}

const ROTULOS_TOTAL: Record<string, string> = {
  soma: 'Total',
  media: 'Média',
  min: 'Mínimo',
  max: 'Máximo',
  contagem: 'Qtd.',
};

/** Rodapé: contagem é sempre um número inteiro; média de inteiros ganha 2 casas. */
export function formatarTotal(valor: unknown, coluna: ColunaSchema): ReactNode {
  let tipo = coluna.tipo;
  let config = coluna.config;
  if (coluna.totalizar === 'contagem') {
    tipo = 'numero';
    config = { casas: 0 };
  } else if (coluna.totalizar === 'media' && coluna.tipo === 'numero') {
    tipo = 'decimal';
    config = { ...config, casas: 2 };
  }
  return (
    <>
      <span className="pci-exibicao-total-rotulo">{ROTULOS_TOTAL[coluna.totalizar] ?? 'Total'}: </span>
      {formatarValor(valor, { ...coluna, tipo, config })}
    </>
  );
}
