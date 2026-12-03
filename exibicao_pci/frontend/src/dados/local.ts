import type { ColunaSchema, ExibicaoSchema, Linha, ParametrosConsulta, RespostaDados } from '../types/schema';

/**
 * Consulta no aparelho, sem internet, sobre a cópia que o servidor manda com
 * ?tudo=1 (exibicao_pci.consulta.consultar_para_offline): busca, filtros,
 * ordenação, paginação e totais, imitando o servidor (consulta.py).
 *
 * Diferenças aceitas: a busca ignora acentos; filtro com valor inválido é
 * ignorado (o servidor responderia 400); com a cópia incompleta (limite da
 * exibição), contagem e páginas são só do que está no aparelho e o rodapé
 * de totais não aparece, para não somar só uma parte achando que é tudo.
 */

/** Resposta de ?tudo=1. `completo` = veio tudo (a exibição não passou do limite offline). */
export interface CopiaOffline extends RespostaDados {
  completo?: boolean;
}

const SUFIXOS_INTERVALO = ['__gte', '__lte'] as const;
const VERDADEIROS = new Set(['true', '1', 'sim']);
const FALSOS = new Set(['false', '0', 'nao', 'não']);
const TIPOS_NUMERICOS = new Set(['numero', 'decimal', 'moeda']);
const MAX_PAGINACAO = 200;

function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function comoTexto(valor: unknown): string {
  return valor === null || valor === undefined ? '' : String(valor);
}

function comoNumero(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const numero = typeof valor === 'number' ? valor : Number(String(valor).replace(',', '.'));
  return Number.isFinite(numero) ? numero : null;
}

function separarOperador(chave: string): [string, string] {
  for (const sufixo of SUFIXOS_INTERVALO) if (chave.endsWith(sufixo)) return [chave.slice(0, -sufixo.length), sufixo];
  return [chave, ''];
}

/** Condição de um filtro do usuário, ou null se for inválido (ignorado). */
function condicaoDoFiltro(coluna: ColunaSchema, operador: string, bruto: string): ((linha: Linha) => boolean) | null {
  const nome = coluna.name;
  const tipo = coluna.filtro;
  if ((tipo === 'texto' || tipo === 'booleano' || tipo === 'escolha') && operador) return null;
  if ((tipo === 'numero' || tipo === 'data') && !operador) return null;

  if (tipo === 'texto') {
    const alvo = normalizar(bruto);
    return (linha) => normalizar(comoTexto(linha[nome])).includes(alvo);
  }
  if (tipo === 'booleano') {
    const minusculo = bruto.toLowerCase();
    if (!VERDADEIROS.has(minusculo) && !FALSOS.has(minusculo)) return null;
    const esperado = VERDADEIROS.has(minusculo);
    return (linha) => linha[nome] === esperado;
  }
  if (tipo === 'escolha') {
    // A linha traz o rótulo da escolha (valor_bruto); o filtro, o valor.
    const opcao = (coluna.opcoes ?? []).find((o) => String(o.value) === bruto);
    if (!opcao) return null;
    return (linha) => linha[nome] === opcao.label || String(linha[nome]) === String(opcao.value);
  }
  if (tipo === 'numero') {
    const limite = comoNumero(bruto);
    if (limite === null) return null;
    return (linha) => {
      const valor = comoNumero(linha[nome]);
      if (valor === null) return false;
      return operador === '__gte' ? valor >= limite : valor <= limite;
    };
  }
  if (tipo === 'data') {
    const dia = bruto.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return null;
    // ISO: a data (no fuso do projeto, como o servidor serializa) são os 10 primeiros caracteres.
    return (linha) => {
      const valor = comoTexto(linha[nome]).slice(0, 10);
      if (!valor) return false;
      return operador === '__gte' ? valor >= dia : valor <= dia;
    };
  }
  return null;
}

function filtrar(linhas: Linha[], schema: ExibicaoSchema, params: ParametrosConsulta): Linha[] {
  let resultado = linhas;
  const busca = params.busca.trim();
  if (schema.busca && busca) {
    const alvo = normalizar(busca);
    const buscaveis = schema.colunas.filter((c) => c.buscavel).map((c) => c.name);
    if (buscaveis.length) {
      resultado = resultado.filter((linha) => buscaveis.some((nome) => normalizar(comoTexto(linha[nome])).includes(alvo)));
    }
  }
  const filtraveis = new Map(schema.colunas.filter((c) => c.filtravel).map((c) => [c.name, c]));
  for (const [chave, valor] of Object.entries(params.filtros)) {
    const bruto = valor?.trim();
    if (!bruto) continue;
    const [nome, operador] = separarOperador(chave);
    const coluna = filtraveis.get(nome);
    const condicao = coluna ? condicaoDoFiltro(coluna, operador, bruto) : null;
    if (condicao) resultado = resultado.filter(condicao);
  }
  return resultado;
}

/** A pedida, se for de coluna ordenável (ou a pk); senão a da cópia (padrão da exibição). */
function ordenacaoEfetiva(schema: ExibicaoSchema, copia: CopiaOffline, pedida: string): string {
  const ordenaveis = new Set([...schema.colunas.filter((c) => c.ordenavel).map((c) => c.name), schema.campo_id]);
  return pedida && ordenaveis.has(pedida.replace(/^-/, '')) ? pedida : copia.ordenar;
}

function comparar(a: unknown, b: unknown, numerico: boolean): number {
  if (numerico) {
    const na = comoNumero(a);
    const nb = comoNumero(b);
    if (na !== null && nb !== null) return na - nb;
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return comoTexto(a).localeCompare(comoTexto(b), 'pt-BR', { numeric: true });
}

function ordenar(linhas: Linha[], schema: ExibicaoSchema, copia: CopiaOffline, ordenacao: string): Linha[] {
  if (!ordenacao || ordenacao === copia.ordenar) return linhas; // a cópia já vem na ordenação padrão
  const decrescente = ordenacao.startsWith('-');
  const nome = ordenacao.replace(/^-/, '');
  const coluna = schema.colunas.find((c) => c.name === nome);
  const numerico = nome === schema.campo_id || (coluna ? TIPOS_NUMERICOS.has(String(coluna.tipo)) || coluna.filtro === 'numero' : false);
  // Como o Postgres: nulos no fim na crescente e no começo na decrescente. Empate: ordem da cópia.
  return linhas
    .map((linha, i) => ({ linha, i }))
    .sort((x, y) => {
      const a = x.linha[nome];
      const b = y.linha[nome];
      const nuloA = a === null || a === undefined;
      const nuloB = b === null || b === undefined;
      let r: number;
      if (nuloA || nuloB) r = nuloA === nuloB ? 0 : nuloA ? 1 : -1;
      else r = comparar(a, b, numerico);
      if (decrescente) r = -r;
      return r || x.i - y.i;
    })
    .map(({ linha }) => linha);
}

function calcularTotais(linhas: Linha[], schema: ExibicaoSchema): Record<string, unknown> {
  const totais: Record<string, unknown> = {};
  for (const coluna of schema.colunas) {
    if (!coluna.totalizar) continue;
    const valores = linhas.map((l) => l[coluna.name]).filter((v) => v !== null && v !== undefined);
    if (coluna.totalizar === 'contagem') {
      totais[coluna.name] = valores.length;
      continue;
    }
    const numeros = valores.map(comoNumero).filter((n): n is number => n !== null);
    if (!numeros.length) {
      totais[coluna.name] = null;
    } else if (coluna.totalizar === 'soma') {
      totais[coluna.name] = numeros.reduce((s, n) => s + n, 0);
    } else if (coluna.totalizar === 'media') {
      totais[coluna.name] = numeros.reduce((s, n) => s + n, 0) / numeros.length;
    } else {
      totais[coluna.name] = coluna.totalizar === 'min' ? Math.min(...numeros) : Math.max(...numeros);
    }
  }
  return totais;
}

/** Uma página de dados, como o servidor devolveria, calculada sobre a cópia offline. */
export function consultarLocal(copia: CopiaOffline, schema: ExibicaoSchema, params: ParametrosConsulta): RespostaDados {
  const filtradas = filtrar(copia.linhas, schema, params);
  const ordenacao = ordenacaoEfetiva(schema, copia, params.ordenar);
  const ordenadas = ordenar(filtradas, schema, copia, ordenacao);

  const porPagina = Math.max(1, Math.min(schema.paginacao || 1, MAX_PAGINACAO));
  const total = ordenadas.length;
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const pagina = Math.min(Math.max(1, params.pagina), totalPaginas);
  const inicio = (pagina - 1) * porPagina;

  const semRecorte = !params.busca.trim() && !Object.values(params.filtros).some((v) => v?.trim());
  let totais: Record<string, unknown> = {};
  if (copia.completo !== false) totais = semRecorte && copia.totais ? copia.totais : calcularTotais(ordenadas, schema);

  return {
    linhas: ordenadas.slice(inicio, inicio + porPagina),
    total,
    pagina,
    total_paginas: totalPaginas,
    ordenar: ordenacao,
    totais,
  };
}
