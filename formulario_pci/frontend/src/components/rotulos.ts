import type { BuscarOpcoes, FieldSchema, NestedSchema } from '../types/schema';

/**
 * Texto das opções escolhidas num envio: `{campo: "Horta"}` e, nos inlines,
 * `{itens: [{produto: "Alface"}]}`. Só entram campos com opções (FK/M2M ou
 * `options`); M2M vira os rótulos separados por vírgula. Sem rótulo (falha
 * na busca, opção que sumiu), fica o próprio id.
 */
export type Rotulos = Record<string, string | Record<string, string>[]>;

function paraIds(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.map(String);
  if (valor === null || valor === undefined || valor === '' || valor === false) return [];
  return [String(valor)];
}

function temOpcoes(field: FieldSchema): boolean {
  return Boolean(field.fk || field.options);
}

/** Uma busca por campo (com todos os ids das linhas), como a Revisão faz por valor. */
async function mapaDeRotulos(field: FieldSchema, ids: string[], buscar: BuscarOpcoes): Promise<Map<string, string>> {
  if (field.options) return new Map(field.options.map((o) => [String(o.value), o.label]));
  if (ids.length === 0) return new Map();
  try {
    const resposta = await buscar(field, { ids: [...new Set(ids)] });
    return new Map(resposta.opcoes.map((o) => [String(o.value), o.label]));
  } catch {
    return new Map();
  }
}

function rotuloDe(valor: unknown, mapa: Map<string, string>): string {
  return paraIds(valor).map((id) => mapa.get(id) ?? id).join(', ');
}

export async function resolverRotulos(
  fields: FieldSchema[],
  nested: NestedSchema[],
  dados: Record<string, unknown>,
  buscar: BuscarOpcoes,
): Promise<Rotulos> {
  const rotulos: Rotulos = {};

  await Promise.all(
    fields.filter(temOpcoes).filter((f) => f.name in dados).map(async (field) => {
      const mapa = await mapaDeRotulos(field, paraIds(dados[field.name]), buscar);
      rotulos[field.name] = rotuloDe(dados[field.name], mapa);
    }),
  );

  await Promise.all(
    nested.filter((bloco) => Array.isArray(dados[bloco.name])).map(async (bloco) => {
      const linhas = dados[bloco.name] as Record<string, unknown>[];
      const campos = bloco.fields.filter(temOpcoes);
      const mapas = await Promise.all(
        campos.map((field) => mapaDeRotulos(field, linhas.flatMap((l) => paraIds(l[field.name])), buscar)),
      );
      rotulos[bloco.name] = linhas.map((linha) => {
        const saida: Record<string, string> = {};
        campos.forEach((field, i) => {
          if (field.name in linha) saida[field.name] = rotuloDe(linha[field.name], mapas[i] ?? new Map());
        });
        return saida;
      });
    }),
  );

  return rotulos;
}
