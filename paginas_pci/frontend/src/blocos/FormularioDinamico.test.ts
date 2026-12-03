import { describe, expect, it } from 'vitest';
import { SEM_EDICAO, SO_EDICAO, destinoAposSalvar, impedimentoDoFormulario, valorInicialDoId } from './FormularioDinamico';

describe('destinoAposSalvar', () => {
  const apos = { url: '/gp/receber/', campo_id: 'movimentacao_id' };

  it('sem configuração fica na página', () => {
    expect(destinoAposSalvar(undefined, { id: 1 })).toBeNull();
  });

  it('leva o id da resposta', () => {
    expect(destinoAposSalvar(apos, { id: 7, movimentacao_id: 42 })).toBe('/gp/receber/?id=42');
    expect(destinoAposSalvar(apos, { movimentacao_id: 'a b' })).toBe('/gp/receber/?id=a%20b');
  });

  it('sem a chave na resposta fica na página', () => {
    for (const resposta of [{ id: 7 }, { movimentacao_id: null }, { movimentacao_id: '' }, { movimentacao_id: {} }, null, 'x']) {
      expect(destinoAposSalvar(apos, resposta)).toBeNull();
    }
  });

  it('sem campo_id abre a página sem id', () => {
    expect(destinoAposSalvar({ url: '/gp/painel/' }, null)).toBe('/gp/painel/');
  });
});

describe('impedimentoDoFormulario', () => {
  it('formulário comum: cria sem id e recusa id sem edição', () => {
    expect(impedimentoDoFormulario(null, {})).toBeNull();
    expect(impedimentoDoFormulario('5', {})).toBe(SEM_EDICAO);
    expect(impedimentoDoFormulario('5', { permite_edicao: true })).toBeNull();
  });

  it('só de edição: avisa sem id e edita com id', () => {
    const soEdicao = { permite_edicao: true, permite_criacao: false };
    expect(impedimentoDoFormulario(null, soEdicao)).toBe(SO_EDICAO);
    expect(impedimentoDoFormulario('', soEdicao)).toBe(SO_EDICAO);
    expect(impedimentoDoFormulario('5', soEdicao)).toBeNull();
  });
});

describe('id_preenche', () => {
  it('sem edição e com ?id=: cria com o campo preenchido', () => {
    expect(impedimentoDoFormulario('5', {}, 'produto')).toBeNull();
    expect(valorInicialDoId('5', {}, 'produto')).toEqual({ produto: '5' });
  });

  it('sem ?id=: criação vazia', () => {
    expect(impedimentoDoFormulario(null, {}, 'produto')).toBeNull();
    expect(valorInicialDoId(null, {}, 'produto')).toBeUndefined();
    expect(valorInicialDoId('', {}, 'produto')).toBeUndefined();
  });

  it('com edição: ignorado, ?id= continua sendo edição', () => {
    expect(impedimentoDoFormulario('5', { permite_edicao: true }, 'produto')).toBeNull();
    expect(valorInicialDoId('5', { permite_edicao: true }, 'produto')).toBeUndefined();
  });

  it('sem id_preenche nada muda', () => {
    expect(valorInicialDoId('5', {}, undefined)).toBeUndefined();
    expect(impedimentoDoFormulario('5', {}, undefined)).toBe(SEM_EDICAO);
  });
});
