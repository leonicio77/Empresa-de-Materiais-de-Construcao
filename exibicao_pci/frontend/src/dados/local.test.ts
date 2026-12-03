import { describe, expect, it } from 'vitest';
import type { ColunaSchema, ExibicaoSchema, ParametrosConsulta } from '../types/schema';
import { consultarLocal, type CopiaOffline } from './local';

function coluna(name: string, extra: Partial<ColunaSchema> = {}): ColunaSchema {
  return {
    name, label: name, tipo: 'texto', ordenavel: true, buscavel: false, filtravel: false,
    filtro: null, totalizar: '', config: {}, opcoes: null, ...extra,
  };
}

const schema: ExibicaoSchema = {
  colunas: [
    coluna('descricao', { buscavel: true, filtravel: true, filtro: 'texto' }),
    coluna('situacao', { tipo: 'escolha', filtravel: true, filtro: 'escolha', opcoes: [{ value: 'A', label: 'Aberto' }, { value: 'P', label: 'Pago' }] }),
    coluna('valor', { tipo: 'moeda', filtravel: true, filtro: 'numero', totalizar: 'soma' }),
    coluna('vencimento', { tipo: 'data', filtravel: true, filtro: 'data' }),
    coluna('conferido', { tipo: 'booleano', filtravel: true, filtro: 'booleano' }),
  ],
  busca: true,
  paginacao: 2,
  ordenacao_padrao: '',
  campo_id: 'id',
  exportar: false,
};

const copia: CopiaOffline = {
  linhas: [
    { id: 1, descricao: 'Parafusos', situacao: 'Aberto', valor: '10.50', vencimento: '2026-03-01', conferido: true },
    { id: 2, descricao: 'Porcas', situacao: 'Pago', valor: '4.25', vencimento: '2026-04-01', conferido: false },
    { id: 3, descricao: 'Arruelas de pressão', situacao: 'Aberto', valor: '100.00', vencimento: null, conferido: false },
  ],
  total: 3, pagina: 1, total_paginas: 1, ordenar: '', totais: { valor: '114.75' }, completo: true,
};

const params = (extra: Partial<ParametrosConsulta> = {}): ParametrosConsulta => ({ pagina: 1, busca: '', ordenar: '', filtros: {}, ...extra });
const descricoes = (r: { linhas: Record<string, unknown>[] }) => r.linhas.map((l) => l.descricao);

describe('consultarLocal', () => {
  it('pagina como o servidor (e a página fora do intervalo vai para a última)', () => {
    expect(consultarLocal(copia, schema, params())).toMatchObject({ total: 3, pagina: 1, total_paginas: 2 });
    expect(descricoes(consultarLocal(copia, schema, params({ pagina: 9 })))).toEqual(['Arruelas de pressão']);
  });

  it('busca sem caixa e sem acento, só nas colunas buscáveis', () => {
    expect(descricoes(consultarLocal(copia, schema, params({ busca: 'PRESSAO' })))).toEqual(['Arruelas de pressão']);
    expect(consultarLocal(copia, schema, params({ busca: '10.50' })).total).toBe(0);
  });

  it('filtros por tipo; inválido é ignorado', () => {
    const com = (filtros: Record<string, string>) => descricoes(consultarLocal(copia, { ...schema, paginacao: 10 }, params({ filtros })));
    expect(com({ situacao: 'A' })).toEqual(['Parafusos', 'Arruelas de pressão']);
    expect(com({ valor__gte: '5', valor__lte: '50' })).toEqual(['Parafusos']);
    expect(com({ vencimento__gte: '2026-03-15' })).toEqual(['Porcas']);
    expect(com({ conferido: 'sim' })).toEqual(['Parafusos']);
    expect(com({ descricao: 'porc' })).toEqual(['Porcas']);
    expect(com({ valor: '5', situacao: 'X', nao_existe: '1' })).toHaveLength(3);
  });

  it('ordena número como número, nulos no fim, e recusa coluna desconhecida', () => {
    const tudo = { ...schema, paginacao: 10 };
    expect(descricoes(consultarLocal(copia, tudo, params({ ordenar: '-valor' })))).toEqual(['Arruelas de pressão', 'Parafusos', 'Porcas']);
    expect(consultarLocal(copia, tudo, params({ ordenar: 'vencimento' })).linhas.map((l) => l.id)).toEqual([1, 2, 3]);
    expect(consultarLocal(copia, tudo, params({ ordenar: 'xyz' })).ordenar).toBe('');
  });

  it('totais: do servidor sem recorte, do aparelho com recorte, nenhum com a cópia incompleta', () => {
    expect(consultarLocal(copia, schema, params()).totais).toEqual({ valor: '114.75' });
    expect(consultarLocal(copia, schema, params({ filtros: { situacao: 'A' } })).totais).toEqual({ valor: 110.5 });
    expect(consultarLocal({ ...copia, completo: false }, schema, params()).totais).toEqual({});
  });
});
