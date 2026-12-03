import { describe, expect, it } from 'vitest';
import type { Eu, ItemMenuRaiz, Menu } from '../tipos';
import { atalhosCelular, distribuirBarra, filtrarMenu } from './menu';

function item(titulo: string, extra: Partial<ItemMenuRaiz> = {}): ItemMenuRaiz {
  return { titulo, icone: '', url: `/${titulo}/`, externo: false, ativo: false, permissao: '', fixo_celular: false, sub_itens: [], ...extra };
}

const menu = (itens: ItemMenuRaiz[]): Menu => ({ titulo: 'Principal', itens });
const eu = (permissoes: string[], superusuario = false): Eu => ({ nome: 'Ana', superusuario, permissoes, contexto: null, url_sair: '' });

describe('filtrarMenu', () => {
  const base = menu([
    item('livre'),
    item('restrito', { permissao: 'app.view_x' }),
    item('grupo', { url: '#', sub_itens: [item('filho', { permissao: 'app.view_y' })] }),
  ]);

  it('sem dados do usuário mostra só o que não exige permissão', () => {
    expect(filtrarMenu(base, null).itens.map((i) => i.titulo)).toEqual(['livre']);
  });

  it('mostra o que o usuário pode e esconde grupo vazio', () => {
    expect(filtrarMenu(base, eu(['app.view_x'])).itens.map((i) => i.titulo)).toEqual(['livre', 'restrito']);
  });

  it('mantém grupo com filho permitido', () => {
    const filtrado = filtrarMenu(base, eu(['app.view_y']));
    expect(filtrado.itens.map((i) => i.titulo)).toEqual(['livre', 'grupo']);
    expect(filtrado.itens[1]?.sub_itens.map((i) => i.titulo)).toEqual(['filho']);
  });

  it('não altera o menu de entrada', () => {
    const copia = structuredClone(base);
    filtrarMenu(base, eu(['app.view_y']));
    expect(base).toEqual(copia);
  });

  it('superusuário vê tudo', () => {
    expect(filtrarMenu(base, eu([], true)).itens).toHaveLength(3);
  });
});

describe('atalhosCelular', () => {
  it('sem marcados, usa os 4 primeiros com link', () => {
    const m = menu([item('a'), item('g', { url: '#' }), item('b'), item('c'), item('d'), item('e')]);
    expect(atalhosCelular(m).map((i) => i.titulo)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('com mais de 4 marcados, devolve só 4', () => {
    const m = menu(['a', 'b', 'c', 'd', 'e'].map((t) => item(t, { fixo_celular: true })));
    expect(atalhosCelular(m).map((i) => i.titulo)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('com marcados, usa só eles, na ordem', () => {
    const m = menu([item('a'), item('b', { fixo_celular: true }), item('c'), item('d', { fixo_celular: true })]);
    expect(atalhosCelular(m).map((i) => i.titulo)).toEqual(['b', 'd']);
  });
});

describe('distribuirBarra', () => {
  const itens = (n: number) => ['a', 'b', 'c', 'd'].slice(0, n).map((t) => item(t));
  const titulos = (n: number, temRegistrar: boolean) => {
    const { esquerda, direita } = distribuirBarra(itens(n), temRegistrar);
    return [esquerda.map((i) => i.titulo), direita.map((i) => i.titulo)];
  };

  it.each([
    [0, [[], []]],
    [1, [['a'], []]],
    [2, [['a', 'b'], []]],
    [3, [['a', 'b'], ['c']]],
    [4, [['a', 'b'], ['c']]],
  ])('com Registrar e %i atalhos: 2 à esquerda, 1 à direita, no máximo 3', (n, esperado) => {
    expect(titulos(n, true)).toEqual(esperado);
  });

  it.each([
    [0, [[], []]],
    [1, [['a'], []]],
    [2, [['a', 'b'], []]],
    [3, [['a', 'b', 'c'], []]],
    [4, [['a', 'b', 'c', 'd'], []]],
  ])('sem Registrar e %i atalhos: todos em sequência, até 4', (n, esperado) => {
    expect(titulos(n, false)).toEqual(esperado);
  });

  it('sem Registrar, corta no quinto', () => {
    const cinco = ['a', 'b', 'c', 'd', 'e'].map((t) => item(t));
    expect(distribuirBarra(cinco, false).esquerda.map((i) => i.titulo)).toEqual(['a', 'b', 'c', 'd']);
  });
});
