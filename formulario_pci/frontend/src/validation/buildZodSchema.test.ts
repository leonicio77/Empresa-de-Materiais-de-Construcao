import { describe, expect, it } from 'vitest';
import { buildZodSchema } from './buildZodSchema';
import type { FieldSchema, NestedSchema } from '../types/schema';

function field(overrides: Partial<FieldSchema>): FieldSchema {
  return {
    name: 'campo',
    type: 'text',
    label: 'Campo',
    required: true,
    options: null,
    fk: null,
    config: {},
    ...overrides,
  };
}

describe('buildZodSchema — seleção', () => {
  it('picker obrigatório recusa vazio e aceita número como texto', () => {
    const schema = buildZodSchema([field({ type: 'picker' })]);
    expect(schema.safeParse({ campo: '' }).success).toBe(false);
    expect(schema.safeParse({ campo: 5 })).toEqual({ success: true, data: { campo: '5' } });
  });

  it('picker opcional aceita vazio', () => {
    const schema = buildZodSchema([field({ type: 'picker', required: false })]);
    expect(schema.safeParse({ campo: undefined })).toEqual({ success: true, data: { campo: '' } });
  });

  it('multi obrigatório exige pelo menos um; normaliza o valor dos checkboxes', () => {
    const schema = buildZodSchema([field({ type: 'multi' })]);
    expect(schema.safeParse({ campo: [] }).success).toBe(false);
    expect(schema.safeParse({ campo: false }).success).toBe(false);
    expect(schema.safeParse({ campo: [1, '2'] })).toEqual({ success: true, data: { campo: ['1', '2'] } });
    expect(schema.safeParse({ campo: '3' })).toEqual({ success: true, data: { campo: ['3'] } });
  });

  it('multi opcional vira lista vazia', () => {
    const schema = buildZodSchema([field({ type: 'multi', required: false })]);
    expect(schema.safeParse({})).toEqual({ success: true, data: { campo: [] } });
  });
});

describe('buildZodSchema', () => {
  it('rejects an empty string for a required text field', () => {
    const schema = buildZodSchema([field({ type: 'text' })]);
    expect(schema.safeParse({ campo: '' }).success).toBe(false);
  });

  it('accepts a filled required text field', () => {
    const schema = buildZodSchema([field({ type: 'text' })]);
    expect(schema.safeParse({ campo: 'valor' }).success).toBe(true);
  });

  it('allows omitting an optional text field', () => {
    const schema = buildZodSchema([field({ type: 'text', required: false })]);
    expect(schema.safeParse({ campo: undefined }).success).toBe(true);
  });

  it('rejects an invalid email', () => {
    const schema = buildZodSchema([field({ name: 'email', type: 'email' })]);
    expect(schema.safeParse({ email: 'not-an-email' }).success).toBe(false);
  });

  it('accepts a valid email', () => {
    const schema = buildZodSchema([field({ name: 'email', type: 'email' })]);
    expect(schema.safeParse({ email: 'a@b.com' }).success).toBe(true);
  });

  it('requires a numeric value for number fields', () => {
    const schema = buildZodSchema([field({ name: 'idade', type: 'number' })]);
    expect(schema.safeParse({ idade: 'abc' }).success).toBe(false);
  });

  it('número vazio (NaN do input) é vazio: passa se opcional, "obrigatório" se não', () => {
    const opcional = buildZodSchema([field({ name: 'idade', type: 'number', required: false })]);
    expect(opcional.safeParse({ idade: NaN }).success).toBe(true);
    const obrigatorio = buildZodSchema([field({ name: 'peso', label: 'Peso', type: 'peso', required: true })]);
    const r = obrigatorio.safeParse({ peso: NaN });
    expect(r.success).toBe(false);
    expect(r.error!.issues[0]!.message).toBe('Peso é obrigatório');
  });

  it('accepts a numeric value for number fields', () => {
    const schema = buildZodSchema([field({ name: 'idade', type: 'number' })]);
    expect(schema.safeParse({ idade: 42 }).success).toBe(true);
  });

  it('accepts a boolean for checkbox fields', () => {
    const schema = buildZodSchema([
      field({ name: 'aceita', type: 'checkbox', required: false }),
    ]);
    expect(schema.safeParse({ aceita: true }).success).toBe(true);
  });

  it('rejects a malformed date', () => {
    const schema = buildZodSchema([field({ name: 'nascimento', type: 'data' })]);
    expect(schema.safeParse({ nascimento: '31/12/2024' }).success).toBe(false);
  });

  it('accepts a well-formed date', () => {
    const schema = buildZodSchema([field({ name: 'nascimento', type: 'data' })]);
    expect(schema.safeParse({ nascimento: '2024-12-31' }).success).toBe(true);
  });

  it('rejects a malformed phone number', () => {
    const schema = buildZodSchema([field({ name: 'telefone', type: 'telefone' })]);
    expect(schema.safeParse({ telefone: '11999999999' }).success).toBe(false);
  });

  it('accepts a well-formed phone number', () => {
    const schema = buildZodSchema([field({ name: 'telefone', type: 'telefone' })]);
    expect(schema.safeParse({ telefone: '(11) 99999-9999' }).success).toBe(true);
  });

  it('accepts a numeric value for preco fields', () => {
    const schema = buildZodSchema([field({ name: 'valor', type: 'preco' })]);
    expect(schema.safeParse({ valor: 19.9 }).success).toBe(true);
  });

  it('rejects an empty value for cpf fields', () => {
    const schema = buildZodSchema([field({ name: 'cpf', type: 'cpf' })]);
    expect(schema.safeParse({ cpf: '' }).success).toBe(false);
  });
});

describe('buildZodSchema com inline', () => {
  const descricao: FieldSchema = { name: 'descricao', type: 'text', label: 'Descrição', required: true, options: null, fk: null, config: {} };
  const itens: NestedSchema = { name: 'itens', label: 'Itens', min: 1, max: 2, fields: [descricao] };

  it('valida as linhas e os limites', () => {
    const schema = buildZodSchema([], [itens]);
    expect(schema.safeParse({ itens: [{ descricao: 'A' }] }).success).toBe(true);
    const vazio = schema.safeParse({ itens: [] });
    expect(vazio.success).toBe(false);
    expect(vazio.error!.issues[0]!.message).toBe('Mínimo de 1 item(ns).');
    const demais = schema.safeParse({ itens: [{ descricao: 'A' }, { descricao: 'B' }, { descricao: 'C' }] });
    expect(demais.error!.issues[0]!.message).toBe('Máximo de 2 item(ns).');
    const linhaRuim = schema.safeParse({ itens: [{ descricao: '' }] });
    expect(linhaRuim.error!.issues[0]!.path).toEqual(['itens', 0, 'descricao']);
  });

  it('sem valor conta como lista vazia e o id da linha é mantido', () => {
    expect(buildZodSchema([], [{ ...itens, min: 0 }]).parse({})).toEqual({ itens: [] });
    expect(buildZodSchema([], [itens]).parse({ itens: [{ id: 7, descricao: 'A' }] })).toEqual({ itens: [{ id: 7, descricao: 'A' }] });
  });
});

function campoComRegra(name: string, extra: Partial<FieldSchema> = {}): FieldSchema {
  return { name, type: 'text', label: name, required: false, options: null, fk: null, config: {}, ...extra };
}

describe('buildZodSchema com regras', () => {
  const fields = [
    campoComRegra('parada', { type: 'checkbox' }),
    campoComRegra('motivo', { required: true, label: 'Motivo', mostrarSe: { campo: 'parada', valores: [true] } }),
    campoComRegra('ganho', { type: 'number', formula: { campo: 'x' }, readonly: true }),
  ];

  it('obrigatório escondido não bloqueia', () => {
    expect(buildZodSchema(fields).safeParse({ parada: false }).success).toBe(true);
  });

  it('obrigatório visível bloqueia no caminho do campo', () => {
    const r = buildZodSchema(fields).safeParse({ parada: true, motivo: '' });
    expect(r.success).toBe(false);
    expect(r.error!.issues).toEqual([expect.objectContaining({ path: ['motivo'], message: 'Motivo é obrigatório' })]);
  });

  it('calculado aceita qualquer valor (o servidor recalcula)', () => {
    expect(buildZodSchema(fields).safeParse({ parada: false, ganho: null }).success).toBe(true);
  });

  it('nas linhas, a condição é da própria linha', () => {
    const nested: NestedSchema[] = [{
      name: 'itens', label: 'Itens', min: 0, max: null,
      fields: [campoComRegra('brinde', { type: 'checkbox' }), campoComRegra('obs', { required: true, label: 'Obs', mostrarSe: { campo: 'brinde', valores: [true] } })],
    }];
    const r = buildZodSchema([], nested).safeParse({ itens: [{ brinde: false }, { brinde: true, obs: '' }] });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.path)).toEqual([['itens', 1, 'obs']]);
  });
});
