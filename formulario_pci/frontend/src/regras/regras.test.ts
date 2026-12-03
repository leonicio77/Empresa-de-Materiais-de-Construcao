import { describe, expect, it } from 'vitest';
import casos from './casos_formula.json';
import {
  aplicarRegras, arredondar, avaliarFormula, condicaoCasa, regrasDoFormulario, removerEscondidos,
} from './regras';
import type { FieldSchema, NestedSchema, NoFormula } from '../types/schema';

function campo(name: string, extra: Partial<FieldSchema> = {}): FieldSchema {
  return { name, type: 'number', label: name, required: false, options: null, fk: null, config: {}, ...extra };
}
const menos = (a: string, b: string): NoFormula => ({ op: '-', a: { campo: a }, b: { campo: b } });

describe('fórmula: casos compartilhados com o backend', () => {
  for (const caso of casos as Array<Record<string, any>>) {
    it(caso.nome, () => {
      const valor = arredondar(avaliarFormula(caso.ast, caso.valores, caso.linhas ?? {}), caso.casas ?? undefined);
      expect(valor).toBe(caso.esperado === null ? null : Number(caso.esperado));
    });
  }
});

describe('condicaoCasa', () => {
  it('compara como texto, multi por interseção, vazio nunca casa', () => {
    const cond = { campo: 'x', valores: [true, 3, 'B'] };
    expect(condicaoCasa(cond, true)).toBe(true);
    expect(condicaoCasa(cond, false)).toBe(false);
    expect(condicaoCasa(cond, '3')).toBe(true);
    expect(condicaoCasa(cond, 3)).toBe(true);
    expect(condicaoCasa(cond, 'b')).toBe(false);
    expect(condicaoCasa(cond, ['1', '3'])).toBe(true);
    for (const vazio of [null, undefined, '', []]) expect(condicaoCasa(cond, vazio)).toBe(false);
    expect(condicaoCasa({ campo: 'x', valores: [false] }, false)).toBe(true);
  });

  it('negar inverte, e vazio casa', () => {
    const cond = { campo: 'x', valores: ['kg', 'l'], negar: true };
    expect(condicaoCasa(cond, 'kg')).toBe(false);
    expect(condicaoCasa(cond, 'un')).toBe(true);
    expect(condicaoCasa(cond, ['un', 'kg'])).toBe(false);
    for (const vazio of [null, undefined, '', []]) expect(condicaoCasa(cond, vazio)).toBe(true);
  });

  it('negar com via: atributo desconhecido conta como vazio', () => {
    const cond = { campo: 'produto', valores: ['kg'], via: 'unidade__sigla', negar: true };
    expect(condicaoCasa(cond, '7', { valor: '7', atributos: { unidade__sigla: 'kg' } })).toBe(false);
    expect(condicaoCasa(cond, '7', { valor: '7', atributos: { unidade__sigla: 'un' } })).toBe(true);
    expect(condicaoCasa(cond, '7', { valor: '8', atributos: { unidade__sigla: 'kg' } })).toBe(true);
  });
});

describe('aplicarRegras', () => {
  const campos = [
    campo('parada', { type: 'checkbox' }),
    campo('motivo', { type: 'text', mostrarSe: { campo: 'parada', valores: [true] } }),
    campo('duracao', { mostrarSe: { campo: 'motivo', valores: ['quebra'] } }),
    campo('ganho', { formula: { op: '+', a: menos('final', 'inicial'), b: { campo: 'duracao' } }, config: { casas: 2 } }),
    campo('inicial'),
    campo('final'),
  ];

  it('esconde em cascata e o escondido vira vazio na fórmula', () => {
    const r = aplicarRegras(campos, { parada: false, motivo: 'quebra', duracao: 1, inicial: 1, final: 2 });
    expect([...r.escondidos].sort()).toEqual(['duracao', 'motivo']);
    expect(r.calculados.get('ganho')).toBeNull();
  });

  it('calcula com tudo visível', () => {
    const r = aplicarRegras(campos, { parada: true, motivo: 'quebra', duracao: 0.005, inicial: 1, final: 2 });
    expect(r.escondidos.size).toBe(0);
    expect(r.calculados.get('ganho')).toBe(1.01);
  });
});

describe('regrasDoFormulario', () => {
  const nested: NestedSchema[] = [{
    name: 'itens', label: 'Itens', min: 0, max: null,
    fields: [
      campo('qtd'), campo('preco'),
      campo('brinde', { type: 'checkbox' }),
      campo('subtotal', { formula: { op: '*', a: { campo: 'qtd' }, b: { campo: 'preco' } }, config: { casas: 2 } }),
      campo('desconto', { mostrarSe: { campo: 'brinde', valores: [true] } }),
    ],
  }];
  const fields = [campo('total', { formula: { soma: { inline: 'itens', campo: 'subtotal' } }, config: { casas: 2 } })];

  it('calcula as linhas, esconde por linha e soma no mestre', () => {
    const r = regrasDoFormulario(fields, nested, {
      itens: [{ qtd: 2, preco: 1.25, brinde: false, desconto: 9 }, { qtd: 1, preco: 3, brinde: true, desconto: 1 }],
    });
    expect(r.calculados.get('itens.0.subtotal')).toBe(2.5);
    expect(r.calculados.get('itens.1.subtotal')).toBe(3);
    expect(r.calculados.get('total')).toBe(5.5);
    expect([...r.escondidos]).toEqual(['itens.0.desconto']);
  });

  it('removerEscondidos tira os caminhos sem mexer no original', () => {
    const dados = { motivo: 'x', nome: 'y', itens: [{ desconto: 9, qtd: 1 }] };
    expect(removerEscondidos(dados, new Set(['motivo', 'itens.0.desconto']))).toEqual({ nome: 'y', itens: [{ qtd: 1 }] });
    expect(dados.motivo).toBe('x');
  });
});

describe('condição por atributo da FK (via)', () => {
  const cond = { campo: 'produto', via: 'unidade__sigla', valores: ['kg', 'g'] };
  const escolhido = (valor: string, sigla: string | null) => ({ valor, atributos: { unidade__sigla: sigla } });

  it('compara o atributo da opção escolhida, não o valor', () => {
    expect(condicaoCasa(cond, 7, escolhido('7', 'kg'))).toBe(true);
    expect(condicaoCasa(cond, 7, escolhido('7', 'un'))).toBe(false);
    expect(condicaoCasa(cond, 'kg', undefined)).toBe(false);
  });

  it('atributo desconhecido, nulo ou de outro valor = vazio, não casa', () => {
    expect(condicaoCasa(cond, 7, undefined)).toBe(false);
    expect(condicaoCasa(cond, 7, escolhido('7', null))).toBe(false);
    expect(condicaoCasa(cond, 8, escolhido('7', 'kg'))).toBe(false);
    expect(condicaoCasa(cond, '', escolhido('7', 'kg'))).toBe(false);
  });

  it('cada linha usa os atributos do próprio caminho', () => {
    const fields = [campo('produto', { type: 'picker' }), campo('peso', { mostrarSe: cond })];
    const nested: NestedSchema[] = [{ name: 'itens', label: 'Itens', min: 0, max: null, fields }];
    const { escondidos } = regrasDoFormulario([], nested, { itens: [{ produto: 1 }, { produto: 2 }, { produto: 3 }] }, {
      'itens.0.produto': escolhido('1', 'kg'),
      'itens.1.produto': escolhido('2', 'un'),
    });
    expect([...escondidos].sort()).toEqual(['itens.1.peso', 'itens.2.peso']);
  });
});
