import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gravarCache } from '../api';
import {
  MAX_PRE_CARGA,
  SEM_CONEXAO_SEM_REGISTRO,
  buscarRegistroComCopia,
  chaveRegistro,
  preCarregarRegistros,
} from './registro';

const URL_REGISTRO = '/api/formularios/atender/registro/__id__/';
const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

function online(valor: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(valor);
}

describe('buscarRegistroComCopia', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('com rede: busca e guarda a cópia', async () => {
    online(true);
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ id: 5, nome: 'X' }));
    const r = await buscarRegistroComCopia(URL_REGISTRO, 'atender', '5', {});
    expect(r).toEqual({ dados: { id: 5, nome: 'X' }, salvoEm: null });
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/formularios/atender/registro/5/');
    expect(localStorage.getItem(chaveRegistro('atender', '5'))).toContain('"nome":"X"');
  });

  it('sem rede: usa a cópia, com a hora em que foi salva', async () => {
    online(false);
    gravarCache(chaveRegistro('atender', '5'), { id: 5, nome: 'salvo' });
    const fetch = vi.spyOn(globalThis, 'fetch');
    const r = await buscarRegistroComCopia(URL_REGISTRO, 'atender', '5', {});
    expect(r.dados).toEqual({ id: 5, nome: 'salvo' });
    expect(r.salvoEm).toBeGreaterThan(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rede caída (fetch falha): cai na cópia', async () => {
    online(true);
    gravarCache(chaveRegistro('atender', '5'), { id: 5 });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('sem rede'));
    expect((await buscarRegistroComCopia(URL_REGISTRO, 'atender', '5', {})).dados).toEqual({ id: 5 });
  });

  it('servidor fora (502/503/504, inclusive o 503 do SW sem rede): cai na cópia', async () => {
    online(true); // Wi-Fi sem internet: o navegador diz que está online
    gravarCache(chaveRegistro('atender', '5'), { id: 5 });
    for (const status of [502, 503, 504]) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status }));
      const r = await buscarRegistroComCopia(URL_REGISTRO, 'atender', '5', {});
      expect(r.dados).toEqual({ id: 5 });
      expect(r.salvoEm).toBeGreaterThan(0);
    }
  });

  it('servidor fora e sem cópia: erro claro de sem conexão', async () => {
    online(true);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 503 }));
    await expect(buscarRegistroComCopia(URL_REGISTRO, 'atender', '5', {})).rejects.toThrow(SEM_CONEXAO_SEM_REGISTRO);
  });

  it('500 (erro da aplicação) não usa a cópia', async () => {
    online(true);
    gravarCache(chaveRegistro('atender', '5'), { id: 5 });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ erro: 'Falhou' }, 500));
    await expect(buscarRegistroComCopia(URL_REGISTRO, 'atender', '5', {})).rejects.toThrow('Falhou');
  });

  it('sem rede e sem cópia: erro claro', async () => {
    online(false);
    await expect(buscarRegistroComCopia(URL_REGISTRO, 'atender', '5', {})).rejects.toThrow(SEM_CONEXAO_SEM_REGISTRO);
  });

  it('403/404 do servidor apaga a cópia', async () => {
    online(true);
    gravarCache(chaveRegistro('atender', '5'), { id: 5 });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({}, 404));
    await expect(buscarRegistroComCopia(URL_REGISTRO, 'atender', '5', {})).rejects.toThrow('Registro não encontrado.');
    expect(localStorage.getItem(chaveRegistro('atender', '5'))).toBeNull();
  });
});

describe('preCarregarRegistros', () => {
  const formularios = [{ slug: 'atender', registro_url: URL_REGISTRO }];
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it(`guarda até ${MAX_PRE_CARGA} registros e pula cópias recentes`, async () => {
    online(true);
    gravarCache(chaveRegistro('atender', '1'), { id: 1 });
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ ok: true }));
    const ids = Array.from({ length: 40 }, (_, i) => String(i + 1));
    expect(await preCarregarRegistros(formularios, ids, {})).toBe(MAX_PRE_CARGA);
    expect(fetch).toHaveBeenCalledTimes(MAX_PRE_CARGA);
    expect(fetch.mock.calls.map((c) => c[0])).not.toContain('/api/formularios/atender/registro/1/');
  });

  it('sem rede não faz nada; erro de um registro não para os outros', async () => {
    online(false);
    const fetch = vi.spyOn(globalThis, 'fetch');
    expect(await preCarregarRegistros(formularios, ['1'], {})).toBe(0);
    expect(fetch).not.toHaveBeenCalled();

    online(true);
    fetch.mockImplementation(async (url) => (String(url).includes('/2/') ? json({}, 403) : json({ ok: 1 })));
    expect(await preCarregarRegistros(formularios, ['1', '2', '3'], {})).toBe(2);
    expect(localStorage.getItem(chaveRegistro('atender', '2'))).toBeNull();
  });
});
