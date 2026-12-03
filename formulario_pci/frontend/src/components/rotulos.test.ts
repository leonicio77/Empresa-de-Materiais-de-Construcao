import { describe, expect, it, vi } from 'vitest';
import { resolverRotulos } from './rotulos';
import type { BuscarOpcoes, FieldSchema, NestedSchema } from '../types/schema';

const base = { required: false, options: null, fk: null, config: {} };
const fk = (name: string): FieldSchema => ({ ...base, name, type: 'picker', label: name, fk: { endpoint: `/op/${name}/`, labelField: 'label' } });
const setor = fk('setor');
const tags = fk('tags');
const cor: FieldSchema = { ...base, name: 'cor', type: 'picker', label: 'Cor', options: [{ value: 'az', label: 'Azul' }] };
const nome: FieldSchema = { ...base, name: 'nome', type: 'text', label: 'Nome' };
const produto = fk('produto');
const itens: NestedSchema = { name: 'itens', label: 'Itens', min: 0, max: null, fields: [produto, { ...base, name: 'qtde', type: 'number', label: 'Qtde' }] };

const tabela: Record<string, Record<string, string>> = {
  setor: { '1': 'Horta' },
  tags: { '3': 'A', '4': 'B' },
  produto: { '7': 'Alface', '8': 'Couve' },
};

function buscador(): BuscarOpcoes {
  return vi.fn(async (field: FieldSchema, filtro: { ids?: string[] }) => ({
    opcoes: (filtro.ids ?? []).filter((id) => tabela[field.name][id]).map((id) => ({ value: Number(id), label: tabela[field.name][id] })),
    completo: true,
  }));
}

describe('resolverRotulos', () => {
  it('resolve FK, M2M, options e inline, uma busca por campo', async () => {
    const buscar = buscador();
    const rotulos = await resolverRotulos(
      [setor, tags, cor, nome],
      [itens],
      { setor: 1, tags: [3, 4], cor: 'az', nome: 'x', itens: [{ produto: 7, qtde: 2 }, { produto: 8, qtde: 1 }] },
      buscar,
    );
    expect(rotulos).toEqual({
      setor: 'Horta',
      tags: 'A, B',
      cor: 'Azul',
      itens: [{ produto: 'Alface' }, { produto: 'Couve' }],
    });
    expect(buscar).toHaveBeenCalledTimes(3);
    expect(buscar).toHaveBeenCalledWith(produto, { ids: ['7', '8'] });
  });

  it('campo ausente (escondido) não entra; vazio vira texto vazio', async () => {
    const rotulos = await resolverRotulos([setor, cor], [], { cor: '' }, buscador());
    expect(rotulos).toEqual({ cor: '' });
  });

  it('falha na busca ou opção que sumiu: fica o id', async () => {
    const falha: BuscarOpcoes = vi.fn(async () => { throw new Error('offline'); });
    expect(await resolverRotulos([setor], [], { setor: 1 }, falha)).toEqual({ setor: '1' });
    expect(await resolverRotulos([setor], [], { setor: 99 }, buscador())).toEqual({ setor: '99' });
  });
});
