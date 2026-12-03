import { z, type ZodTypeAny } from 'zod';
import { aplicarRegras, atributosDaLinha, regrasDoFormulario, type Atributos } from '../regras/regras';
import type { FieldSchema, NestedSchema } from '../types/schema';

const NUMERICOS = new Set(['number', 'preco', 'peso']);

function numero(field: FieldSchema): ZodTypeAny {
  return z.number({
    invalid_type_error: `${field.label} deve ser um número`,
    required_error: `${field.label} é obrigatório`,
  });
}

/** Input numérico vazio chega como NaN (valueAsNumber): é vazio, não "não é número". */
const nanVazio = (valor: unknown) => (typeof valor === 'number' && Number.isNaN(valor) ? undefined : valor);

function baseSchemaForField(field: FieldSchema): ZodTypeAny {
  switch (field.type) {
    case 'number':
      return numero(field);
    case 'checkbox':
      return z.boolean();
    case 'email':
      return z.string().email(`${field.label} inválido`);
    case 'data':
      return z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${field.label} inválida`);
    case 'telefone':
      return z.string().regex(/^\(\d{2}\) \d{4,5}-\d{4}$/, `${field.label} inválido`);
    case 'preco':
    case 'peso':
      return numero(field);
    default:
      return z.string();
  }
}

const paraTexto = (valor: unknown) => (valor === null || valor === undefined ? '' : String(valor));

/** Checkboxes do react-hook-form devolvem array, o valor único ou false; o autocomplete, array. */
function paraLista(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.map(String);
  if (valor === null || valor === undefined || valor === '' || valor === false) return [];
  return [String(valor)];
}

/** picker: o valor chega como número (dados iniciais) ou texto (select); multi: lista de textos. */
function selectionSchema(field: FieldSchema): ZodTypeAny {
  const obrigatorio = `${field.label} é obrigatório`;
  if (field.type === 'multi') {
    const lista = z.array(z.string());
    return z.preprocess(paraLista, field.required ? lista.min(1, obrigatorio) : lista);
  }
  const texto = z.string();
  return z.preprocess(paraTexto, field.required ? texto.min(1, obrigatorio) : texto);
}

/** arquivo: o valor é o File escolhido (ou null). */
function arquivoSchema(field: FieldSchema): ZodTypeAny {
  const arquivo = z.custom<File>((valor) => typeof File !== 'undefined' && valor instanceof File, {
    message: `${field.label} é obrigatório`,
  });
  return field.required ? arquivo : arquivo.optional().nullable();
}

function schemaDoCampo(field: FieldSchema): ZodTypeAny {
  if (field.type === 'arquivo') return arquivoSchema(field);
  if (field.type === 'picker' || field.type === 'multi') return selectionSchema(field);
  let fieldSchema = baseSchemaForField(field);
  if (field.required) {
    if (fieldSchema instanceof z.ZodString) fieldSchema = fieldSchema.min(1, `${field.label} é obrigatório`);
  } else {
    fieldSchema = fieldSchema.optional().nullable();
  }
  return NUMERICOS.has(field.type) ? z.preprocess(nanVazio, fieldSchema) : fieldSchema;
}

const temRegra = (field: FieldSchema) => Boolean(field.mostrarSe || field.formula);

/** Calculado e condicional entram sem validação no shape; o condicional é validado em comCondicionais, se visível. */
function camposShape(fields: FieldSchema[]): Record<string, ZodTypeAny> {
  return Object.fromEntries(fields.map((f) => [f.name, temRegra(f) ? z.any() : schemaDoCampo(f)]));
}

/** Erros de cada campo condicional visível de `dados`, validado com o schema real dele. */
function validarCondicionais(
  condicionais: FieldSchema[],
  reais: Map<string, ZodTypeAny>,
  dados: Record<string, unknown>,
  ocultos: Set<string>,
  ctx: z.RefinementCtx,
  caminho: (string | number)[] = [],
): void {
  for (const field of condicionais) {
    if (ocultos.has(field.name)) continue;
    const resultado = reais.get(field.name)!.safeParse(dados[field.name]);
    if (resultado.success) continue;
    for (const issue of resultado.error.issues) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: issue.message, path: [...caminho, field.name, ...issue.path] });
    }
  }
}

const condicionaisDe = (fields: FieldSchema[]) => fields.filter((f) => f.mostrarSe && !f.formula);
const reaisDe = (condicionais: FieldSchema[]) => new Map(condicionais.map((f) => [f.name, schemaDoCampo(f)]));

/** Lê, na hora de validar, os atributos das opções escolhidas (mudam depois de montado o schema). */
type ObterAtributos = () => Atributos;

/**
 * Linhas de um inline: o `id` (linha existente, na edição) passa adiante. Os
 * condicionais são validados na lista (não na linha) para saber o índice e,
 * com ele, os atributos da linha (`itens.0.produto`).
 */
function inlineSchema(bloco: NestedSchema, atributos: ObterAtributos): ZodTypeAny {
  const linha = z.object({
    ...camposShape(bloco.fields),
    id: z.union([z.string(), z.number()]).optional().nullable(),
  });
  let lista = z.array(linha).min(bloco.min, `Mínimo de ${bloco.min} item(ns).`);
  if (bloco.max !== null) lista = lista.max(bloco.max, `Máximo de ${bloco.max} item(ns).`);
  const condicionais = condicionaisDe(bloco.fields);
  if (condicionais.length === 0) return z.preprocess((valor) => valor ?? [], lista);
  const reais = reaisDe(condicionais);
  const comRegras = lista.superRefine((linhas, ctx) => {
    linhas.forEach((dados, indice) => {
      const daLinha = atributosDaLinha(atributos(), `${bloco.name}.${indice}.`);
      const ocultos = aplicarRegras(bloco.fields, dados, {}, daLinha).escondidos;
      validarCondicionais(condicionais, reais, dados, ocultos, ctx, [indice]);
    });
  });
  return z.preprocess((valor) => valor ?? [], comRegras);
}

export function buildZodSchema(fields: FieldSchema[], nested: NestedSchema[] = [], atributos: ObterAtributos = () => ({})) {
  const shape = camposShape(fields);
  for (const bloco of nested) shape[bloco.name] = inlineSchema(bloco, atributos);
  const objeto = z.object(shape);
  const condicionais = condicionaisDe(fields);
  if (condicionais.length === 0) return objeto;
  const reais = reaisDe(condicionais);
  return objeto.superRefine((dados: Record<string, unknown>, ctx) => {
    const ocultos = regrasDoFormulario(fields, nested, dados, atributos()).escondidos;
    validarCondicionais(condicionais, reais, dados, ocultos, ctx);
  });
}
