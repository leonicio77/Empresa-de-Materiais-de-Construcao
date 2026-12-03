import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigApi } from '../api';
import { INTERVALO_PREPARO_MS, MAX_DETALHES, prepararAparelho } from './preparo';

const api: ConfigApi = {
  urls: { dados: '/d/0/', acao: '/a/0/', csrf: '/c/', eu: '/eu/', preparar: '/api/paginas/preparar/' },
  csrfToken: 'tok',
  getAuthHeaders: () => ({}),
};
const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

describe('prepararAparelho', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  });
  afterEach(() => vi.restoreAllMocks());

  it('guarda a primeira página de opções de cada endpoint e registra o estado', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (url === '/api/paginas/preparar/') return json({ opcoes: ['/op/setor/', '/op/produto/'] });
      if (url === '/op/produto/') return json({}, 403);
      return json({ opcoes: [{ value: 1, label: 'Horta' }], completo: true });
    });
    const estado = await prepararAparelho(api);
    expect(estado).toMatchObject({ total: 2, guardados: 1 });
    expect(JSON.parse(localStorage.getItem('pci_opcoes_/op/setor/') ?? '{}').opcoes).toEqual([{ value: 1, label: 'Horta' }]);
    expect(localStorage.getItem('pci_opcoes_/op/produto/')).toBeNull();
  });

  it('guarda a cópia offline das exibições (com os registros de edição) e os dados dos blocos', async () => {
    const pedidos: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      pedidos.push(String(url));
      if (url === '/api/paginas/preparar/') {
        return json({
          opcoes: [],
          exibicoes: [
            { dados_url: '/ex/mov/dados/', pre_carregar: [{ slug: 'receber', registro_url: '/f/receber/registro/__id__/' }], campo_id: 'id' },
            { dados_url: '/ex/proibida/dados/' },
          ],
          blocos: [{ id: 7, params: { pagina: '1' } }],
        });
      }
      if (url === '/ex/mov/dados/?tudo=1') return json({ linhas: [{ id: 5 }], total: 1, pagina: 1, total_paginas: 1, ordenar: '', completo: true });
      if (url === '/ex/proibida/dados/?tudo=1') return json({ erro: 'não' }, 403);
      if (url === '/f/receber/registro/5/') return json({ id: 5, quantidade: 2 });
      if (url === '/d/7/?pagina=1') return json({ linhas: [], total: 0 });
      return json({}, 404);
    });
    expect(await prepararAparelho(api)).toMatchObject({ total: 3, guardados: 2 });
    expect(JSON.parse(localStorage.getItem('pci_exibicao_tudo_/ex/mov/dados/') ?? '{}').dados.linhas).toEqual([{ id: 5 }]);
    expect(localStorage.getItem('pci_exibicao_tudo_/ex/proibida/dados/')).toBeNull();
    expect(JSON.parse(localStorage.getItem('pci_registro_receber_5') ?? '{}').dados).toEqual({ id: 5, quantidade: 2 });
    expect(localStorage.getItem('pci_bloco_7_pagina=1')).not.toBeNull();
  });

  it('baixa a página de detalhe das primeiras linhas, nas chaves que ela lê', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (url === '/api/paginas/preparar/') {
        return json({
          exibicoes: [{
            dados_url: '/ex/mov/dados/', campo_id: 'id',
            detalhe: { blocos: [{ id: 9, params: {} }], exibicoes: ['/ex/itens/dados/'] },
          }],
        });
      }
      if (url === '/ex/mov/dados/?tudo=1') {
        const linhas = Array.from({ length: MAX_DETALHES + 5 }, (_, i) => ({ id: i + 1 }));
        return json({ linhas, total: linhas.length, pagina: 1, total_paginas: 1, ordenar: '', completo: true });
      }
      if (String(url).startsWith('/d/9/?id=')) return json({ campos: [] });
      return json({ linhas: [], total: 0, pagina: 1, total_paginas: 1, ordenar: '', completo: true });
    });
    await prepararAparelho(api);
    expect(localStorage.getItem('pci_bloco_9_id=1')).not.toBeNull();
    expect(localStorage.getItem('pci_exibicao_tudo_/ex/itens/dados/?id=1')).not.toBeNull();
    expect(localStorage.getItem(`pci_bloco_9_id=${MAX_DETALHES}`)).not.toBeNull();
    expect(localStorage.getItem(`pci_bloco_9_id=${MAX_DETALHES + 1}`)).toBeNull();
  });

  it('não repete antes de 12 h; sem rede ou sem a URL não faz nada', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ opcoes: [] }));
    const agora = Date.now();
    await prepararAparelho(api, agora);
    expect(await prepararAparelho(api, agora + 1000)).toBeNull();
    expect(await prepararAparelho(api, agora + INTERVALO_PREPARO_MS + 1)).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);

    localStorage.clear();
    expect(await prepararAparelho({ ...api, urls: { ...api.urls, preparar: undefined } })).toBeNull();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await prepararAparelho(api)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('servidor recusa (sem login): não registra nada', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({}, 403));
    expect(await prepararAparelho(api)).toBeNull();
    expect(localStorage.getItem('pci_preparo_estado')).toBeNull();
  });
});
