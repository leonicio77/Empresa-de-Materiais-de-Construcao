import { describe, expect, it } from 'vitest';
import type { Eu } from '../tipos';
import { decidirPortao } from './portao';

const AGORA = Date.UTC(2026, 10, 26);
const DIA = 24 * 60 * 60 * 1000;
const ana: Eu = { nome: 'Ana', superusuario: false, permissoes: ['produto.ver'], contexto: null, url_sair: '/sair/' };
const chefe: Eu = { ...ana, superusuario: true, permissoes: [] };

describe('decidirPortao', () => {
  it('página sem permissão: sempre liberada', () => {
    expect(decidirPortao('', { eu: null, salvoEm: 0, rede: 'falhou' }, 7, AGORA)).toBe('liberado');
  });

  it('cópia do dono atual que permite: liberada na hora, mesmo offline', () => {
    expect(decidirPortao('produto.ver', { eu: ana, salvoEm: AGORA - DIA, rede: 'aguardando' }, 7, AGORA)).toBe('liberado');
    expect(decidirPortao('produto.ver', { eu: ana, salvoEm: AGORA - DIA, rede: 'falhou' }, 7, AGORA)).toBe('liberado');
    expect(decidirPortao('produto.editar', { eu: chefe, salvoEm: AGORA, rede: 'falhou' }, 7, AGORA)).toBe('liberado');
  });

  it('sem cópia ou cópia que não permite: espera a rede', () => {
    expect(decidirPortao('produto.ver', { eu: null, salvoEm: 0, rede: 'aguardando' }, 7, AGORA)).toBe('aguardando');
    expect(decidirPortao('produto.editar', { eu: ana, salvoEm: AGORA, rede: 'aguardando' }, 7, AGORA)).toBe('aguardando');
  });

  it('a rede decide quando responde', () => {
    expect(decidirPortao('produto.ver', { eu: ana, salvoEm: AGORA, rede: 'respondeu' }, 7, AGORA)).toBe('liberado');
    expect(decidirPortao('produto.editar', { eu: ana, salvoEm: AGORA, rede: 'respondeu' }, 7, AGORA)).toBe('sem_acesso');
    expect(decidirPortao('produto.ver', { eu: null, salvoEm: 0, rede: 'respondeu' }, 7, AGORA)).toBe('sem_acesso');
  });

  it('sem cópia e sem rede: precisa de internet', () => {
    expect(decidirPortao('produto.ver', { eu: null, salvoEm: 0, rede: 'falhou' }, 7, AGORA)).toBe('precisa_internet');
  });

  it('cópia que não permite e sem rede: sem acesso', () => {
    expect(decidirPortao('produto.editar', { eu: ana, salvoEm: AGORA, rede: 'falhou' }, 7, AGORA)).toBe('sem_acesso');
  });

  it('cópia mais velha que offline_dias: pede internet; 0 = sem limite', () => {
    const velha = { eu: ana, salvoEm: AGORA - 8 * DIA, rede: 'falhou' as const };
    expect(decidirPortao('produto.ver', velha, 7, AGORA)).toBe('copia_vencida');
    expect(decidirPortao('produto.ver', { ...velha, rede: 'aguardando' }, 7, AGORA)).toBe('aguardando');
    expect(decidirPortao('produto.ver', velha, 0, AGORA)).toBe('liberado');
  });
});
