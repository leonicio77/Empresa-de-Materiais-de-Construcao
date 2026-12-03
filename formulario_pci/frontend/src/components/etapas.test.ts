import { describe, expect, it } from 'vitest';
import type { FieldSchema, FormSchema } from '../types/schema';
import { etapaComErro, montarEtapas, nomesDaEtapa } from './etapas';

const campo = (name: string): FieldSchema => ({ name, type: 'text', label: name, required: false, options: null, fk: null, config: {} });
const itens = { name: 'itens', label: 'Itens', min: 0, max: null, fields: [campo('descricao')] };

describe('montarEtapas', () => {
  it('sem etapas: uma só, com tudo', () => {
    const etapas = montarEtapas({ fields: [campo('a')], nested: [itens] });
    expect(etapas).toEqual([{ titulo: '', fields: [campo('a')], nested: [itens] }]);
  });

  it('com etapas: resolve os nomes', () => {
    const schema: FormSchema = {
      fields: [campo('a'), campo('b')],
      nested: [itens],
      etapas: [
        { titulo: 'Um', campos: ['a'], nested: [] },
        { titulo: 'Dois', campos: ['b'], nested: ['itens'] },
      ],
    };
    const etapas = montarEtapas(schema);
    expect(etapas.map((e) => e.titulo)).toEqual(['Um', 'Dois']);
    expect(nomesDaEtapa(etapas[1]!)).toEqual(['b', 'itens']);
    expect(etapaComErro(etapas, ['itens'])).toBe(1);
    expect(etapaComErro(etapas, ['x'])).toBe(-1);
  });
});
