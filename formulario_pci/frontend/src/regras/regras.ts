import type { FieldSchema, MostrarSe, NestedSchema, NoFormula } from '../types/schema';

/** Atributos da opção escolhida num campo FK (FieldOption.atributos). */
export type AtributosDaOpcao = Record<string, string | null>;
/** Atributos da opção de `valor` escolhida num campo (registrados pelo picker). */
export interface AtributosEscolhidos {
  valor: string;
  atributos: AtributosDaOpcao;
}
/** Por nome de campo (`produto`) ou caminho na linha (`itens.0.produto`). */
export type Atributos = Record<string, AtributosEscolhidos>;

/** Linhas de cada inline, para soma(...) no mestre. */
export type Linhas = Record<string, Record<string, unknown>[]>;

export interface ResultadoRegras {
  /** Nomes (ou caminhos `itens.0.campo`) dos campos escondidos. */
  escondidos: Set<string>;
  /** Valor de cada campo calculado visível (null = vazio). */
  calculados: Map<string, number | null>;
}

function numero(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== 'string' || valor.trim() === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

/** Mesmo algoritmo de formula.avaliar no backend: campo vazio ou divisão por zero = null. */
export function avaliarFormula(no: NoFormula, valores: Record<string, unknown>, linhas: Linhas = {}): number | null {
  if ('num' in no) return Number(no.num);
  if ('campo' in no) return numero(valores[no.campo]);
  if ('soma' in no) {
    const { inline, campo } = no.soma;
    return (linhas[inline] ?? []).reduce((total, linha) => total + (numero(linha?.[campo]) ?? 0), 0);
  }
  if ('neg' in no) {
    const valor = avaliarFormula(no.neg, valores, linhas);
    return valor === null ? null : -valor;
  }
  const a = avaliarFormula(no.a, valores, linhas);
  const b = avaliarFormula(no.b, valores, linhas);
  if (a === null || b === null) return null;
  switch (no.op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    default: return b === 0 ? null : a / b;
  }
}

/** Meio para longe do zero, como o ROUND_HALF_UP do backend; sem `casas`, não arredonda. */
export function arredondar(valor: number | null, casas?: number): number | null {
  if (valor === null || casas === undefined) return valor;
  const escalado = Number(`${Math.abs(valor)}e${casas}`);
  const inteiro = Math.round(Number.isFinite(escalado) ? escalado : Math.abs(valor) * 10 ** casas);
  const resultado = Math.sign(valor) * Number(`${inteiro}e-${casas}`);
  return resultado === 0 ? 0 : resultado;
}

/**
 * Comparação como texto (3 e "3" iguais); multi casa se algum valor estiver na lista; vazio nunca casa.
 * Com `via`, compara o atributo da opção escolhida; atributo ainda desconhecido
 * (ou registrado para outro valor) = vazio. Com `negar`, o contrário (vazio casa).
 */
export function condicaoCasa(condicao: MostrarSe, valor: unknown, escolhidos?: AtributosEscolhidos): boolean {
  if (condicao.via) valor = escolhidos && escolhidos.valor === String(valor) ? escolhidos.atributos[condicao.via] : undefined;
  return estaNaLista(condicao, valor) !== Boolean(condicao.negar);
}

function estaNaLista(condicao: MostrarSe, valor: unknown): boolean {
  if (valor === null || valor === undefined || valor === '' || (Array.isArray(valor) && valor.length === 0)) return false;
  const aceitos = new Set(condicao.valores.map(String));
  return Array.isArray(valor) ? valor.some((v) => aceitos.has(String(v))) : aceitos.has(String(valor));
}

function camposDaFormula(no: NoFormula, saida: string[]): string[] {
  if ('campo' in no) saida.push(no.campo);
  else if ('neg' in no) camposDaFormula(no.neg, saida);
  else if ('op' in no) {
    camposDaFormula(no.a, saida);
    camposDaFormula(no.b, saida);
  }
  return saida;
}

/** Campos com regra, cada um depois dos que ele usa (o backend já recusou ciclos). */
function ordemDeAvaliacao(fields: FieldSchema[]): FieldSchema[] {
  const porNome = new Map(fields.map((f) => [f.name, f]));
  const visitados = new Set<string>();
  const ordem: FieldSchema[] = [];
  const visitar = (field: FieldSchema) => {
    if (visitados.has(field.name)) return;
    visitados.add(field.name);
    const dependencias = [
      ...(field.mostrarSe ? [field.mostrarSe.campo] : []),
      ...(field.formula ? camposDaFormula(field.formula, []) : []),
    ];
    for (const nome of dependencias) {
      const dependencia = porNome.get(nome);
      if (dependencia) visitar(dependencia);
    }
    if (field.mostrarSe || field.formula) ordem.push(field);
  };
  fields.forEach(visitar);
  return ordem;
}

/** Atributos de uma linha (`itens.0.produto` → `produto`). */
export function atributosDaLinha(atributos: Atributos, prefixo: string): Atributos {
  const daLinha: Atributos = {};
  for (const [chave, valor] of Object.entries(atributos)) {
    if (chave.startsWith(prefixo)) daLinha[chave.slice(prefixo.length)] = valor;
  }
  return daLinha;
}

/** Regras de um escopo (mestre ou uma linha) — o mesmo que regras.aplicar no backend. */
export function aplicarRegras(fields: FieldSchema[], valores: Record<string, unknown>, linhas: Linhas = {}, atributos: Atributos = {}): ResultadoRegras {
  const escondidos = new Set<string>();
  const calculados = new Map<string, number | null>();
  const atual: Record<string, unknown> = { ...valores };
  for (const field of ordemDeAvaliacao(fields)) {
    const condicao = field.mostrarSe;
    if (condicao && (escondidos.has(condicao.campo) || !condicaoCasa(condicao, atual[condicao.campo], atributos[condicao.campo]))) {
      escondidos.add(field.name);
      continue;
    }
    if (field.formula) {
      const visiveis = Object.fromEntries(Object.entries(atual).filter(([nome]) => !escondidos.has(nome)));
      const valor = arredondar(avaliarFormula(field.formula, visiveis, linhas), field.config.casas as number | undefined);
      atual[field.name] = valor;
      calculados.set(field.name, valor);
    }
  }
  return { escondidos, calculados };
}

/** Formulário inteiro: cada linha de cada inline e depois o mestre (que soma as linhas). Caminhos completos. */
export function regrasDoFormulario(
  fields: FieldSchema[],
  nested: NestedSchema[],
  valores: Record<string, unknown>,
  atributos: Atributos = {},
): ResultadoRegras {
  const escondidos = new Set<string>();
  const calculados = new Map<string, number | null>();
  const linhas: Linhas = {};
  for (const bloco of nested) {
    const brutas = Array.isArray(valores[bloco.name]) ? (valores[bloco.name] as Record<string, unknown>[]) : [];
    linhas[bloco.name] = brutas.map((bruta, indice) => {
      const linha = { ...(bruta ?? {}) };
      const prefixo = `${bloco.name}.${indice}.`;
      const resultado = aplicarRegras(bloco.fields, linha, {}, atributosDaLinha(atributos, prefixo));
      for (const nome of resultado.escondidos) {
        escondidos.add(prefixo + nome);
        linha[nome] = null;
      }
      for (const [nome, valor] of resultado.calculados) {
        calculados.set(prefixo + nome, valor);
        linha[nome] = valor;
      }
      return linha;
    });
  }
  const mestre = aplicarRegras(fields, valores, linhas, atributos);
  mestre.escondidos.forEach((nome) => escondidos.add(nome));
  mestre.calculados.forEach((valor, nome) => calculados.set(nome, valor));
  return { escondidos, calculados };
}

/** Cópia do payload sem os campos escondidos (o servidor os limpa de qualquer forma). */
export function removerEscondidos<T extends Record<string, unknown>>(dados: T, escondidos: Set<string>): T {
  if (escondidos.size === 0) return dados;
  const copia = structuredClone(dados);
  for (const caminho of escondidos) {
    const partes = caminho.split('.');
    const nome = partes.pop()!;
    const alvo = partes.reduce<unknown>((obj, parte) => (obj as Record<string, unknown> | undefined)?.[parte], copia);
    if (alvo && typeof alvo === 'object') delete (alvo as Record<string, unknown>)[nome];
  }
  return copia;
}
