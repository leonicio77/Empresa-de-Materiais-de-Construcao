import type { FieldSchema, FormSchema, NestedSchema } from '../types/schema';

export interface Etapa {
  /** Vazio quando o formulário não tem etapas. */
  titulo: string;
  fields: FieldSchema[];
  nested: NestedSchema[];
}

/** Etapas resolvidas do schema; sem `etapas`, uma só com tudo. */
export function montarEtapas(schema: FormSchema): Etapa[] {
  const nested = schema.nested ?? [];
  if (!schema.etapas?.length) return [{ titulo: '', fields: schema.fields, nested }];
  const campos = new Map(schema.fields.map((f) => [f.name, f]));
  const blocos = new Map(nested.map((n) => [n.name, n]));
  return schema.etapas.map((etapa) => ({
    titulo: etapa.titulo,
    fields: etapa.campos.flatMap((nome) => campos.get(nome) ?? []),
    nested: etapa.nested.flatMap((nome) => blocos.get(nome) ?? []),
  }));
}

/** Nomes validados pelo "Próximo" desta etapa. */
export function nomesDaEtapa(etapa: Etapa): string[] {
  return [...etapa.fields.map((f) => f.name), ...etapa.nested.map((n) => n.name)];
}

/** Índice da primeira etapa com algum destes nomes (de campo ou bloco), ou -1. */
export function etapaComErro(etapas: Etapa[], nomes: string[]): number {
  return etapas.findIndex((etapa) => nomesDaEtapa(etapa).some((nome) => nomes.includes(nome)));
}

/** Etapa com algum campo visível ou algum inline. */
export function etapaVisivel(etapa: Etapa, escondidos: Set<string>): boolean {
  return etapa.nested.length > 0 || etapa.fields.some((f) => !escondidos.has(f.name));
}

/** Próxima (passo 1) ou anterior (passo -1) etapa visível a partir de `de`, ou -1. */
export function etapaVizinha(etapas: Etapa[], de: number, passo: 1 | -1, escondidos: Set<string>): number {
  for (let i = de + passo; i >= 0 && i < etapas.length; i += passo) {
    if (etapaVisivel(etapas[i]!, escondidos)) return i;
  }
  return -1;
}
