import { beforeEach, describe, expect, it } from 'vitest';
import { donoAtual, garantirDonoDoCache } from './dono';

function jwt(claims: Record<string, unknown>): string {
  const base64url = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${base64url({ alg: 'HS256' })}.${base64url(claims)}.assinatura`;
}

function definirCookieDono(valor: string | null) {
  document.cookie = valor === null ? 'pci_dono=; max-age=0; path=/' : `pci_dono=${valor}; path=/`;
}

beforeEach(() => {
  localStorage.clear();
  definirCookieDono(null);
});

describe('donoAtual', () => {
  it('usa o cookie da sessão; sem ele, o do JWT; senão anônimo', () => {
    const headers = { Authorization: `Bearer ${jwt({ user_id: 7 })}` };
    definirCookieDono('abc123');
    expect(donoAtual(headers)).toBe('abc123');

    definirCookieDono(null); // logout: o servidor apagou o cookie
    expect(donoAtual(headers)).toBe('jwt:7');
    expect(donoAtual({ Authorization: `Bearer ${jwt({ sub: 'ana' })}` })).toBe('jwt:ana');
    expect(donoAtual({})).toBe('');
  });

  it('JWT renovado mantém o dono; token opaco distingue usuários', () => {
    expect(donoAtual({ Authorization: `Bearer ${jwt({ user_id: 7, exp: 1 })}` })).toBe(
      donoAtual({ Authorization: `Bearer ${jwt({ user_id: 7, exp: 2 })}` }),
    );
    const ana = donoAtual({ Authorization: 'Bearer token-da-ana' });
    expect(ana).toMatch(/^token:[0-9a-f]+$/);
    expect(ana).not.toContain('token-da-ana');
    expect(donoAtual({ Authorization: 'Bearer token-da-bia' })).not.toBe(ana);
  });
});

describe('garantirDonoDoCache', () => {
  function semear() {
    localStorage.setItem('pci_bloco_1_pagina=1', 'a');
    localStorage.setItem('pci_exibicao_/api/exibicoes/x/dados/?pagina=1', 'a');
    localStorage.setItem('pci_opcoes_vistos_/api/x/', 'a');
    localStorage.setItem('pci_exibicao_colunas_bloco-1', '["valor"]');
    localStorage.setItem('access_token', 't');
  }

  it('outro usuário: apaga os dados do anterior e mantém o resto', () => {
    garantirDonoDoCache('ana');
    semear();
    garantirDonoDoCache('bia');
    expect(localStorage.getItem('pci_bloco_1_pagina=1')).toBeNull();
    expect(localStorage.getItem('pci_exibicao_/api/exibicoes/x/dados/?pagina=1')).toBeNull();
    expect(localStorage.getItem('pci_opcoes_vistos_/api/x/')).toBeNull();
    expect(localStorage.getItem('pci_exibicao_colunas_bloco-1')).toBe('["valor"]');
    expect(localStorage.getItem('access_token')).toBe('t');
  });

  it('mesmo usuário mantém; dono desconhecido (cache antigo) ou logout apaga', () => {
    semear();
    garantirDonoDoCache('ana');
    expect(localStorage.getItem('pci_bloco_1_pagina=1')).toBeNull();

    semear();
    garantirDonoDoCache('ana');
    expect(localStorage.getItem('pci_bloco_1_pagina=1')).toBe('a');

    garantirDonoDoCache('');
    expect(localStorage.getItem('pci_bloco_1_pagina=1')).toBeNull();
  });
});
