const formatos = new Map<string, Intl.NumberFormat>();

function formato(opcoes: Intl.NumberFormatOptions): Intl.NumberFormat {
  const chave = JSON.stringify(opcoes);
  let existente = formatos.get(chave);
  if (!existente) {
    existente = new Intl.NumberFormat('pt-BR', opcoes);
    formatos.set(chave, existente);
  }
  return existente;
}

/** Number de um valor do backend (Decimal chega como string "12.50"); null se não for número. */
export function paraNumero(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor === 'string' && valor.trim() !== '') {
    const n = Number(valor);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** 1234.5 → "1.234,5". `casas` fixa as casas decimais; sem ela, até 2. */
export function formatarNumero(valor: unknown, casas?: number): string {
  const n = paraNumero(valor);
  if (n === null) return String(valor);
  const opcoes: Intl.NumberFormatOptions =
    casas === undefined ? { maximumFractionDigits: 2 } : { minimumFractionDigits: casas, maximumFractionDigits: casas };
  return formato(opcoes).format(n);
}

/**
 * Decimal do banco: inteiro sai sem casas ("4", não "4,00"); fracionário,
 * com as `casas` do campo ("4,50"). `casasFixas` mostra sempre as casas.
 */
export function formatarDecimal(valor: unknown, casas?: number, casasFixas = false): string {
  const n = paraNumero(valor);
  if (!casasFixas && n !== null && Number.isInteger(n)) return formatarNumero(n, 0);
  return formatarNumero(valor, casas);
}

/** 1234.5 → "R$ 1.234,50". */
export function formatarMoeda(valor: unknown, moeda = 'BRL'): string {
  const n = paraNumero(valor);
  if (n === null) return String(valor);
  return formato({ style: 'currency', currency: moeda }).format(n);
}
