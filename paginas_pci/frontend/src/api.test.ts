import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buscarDadosBloco, enviarAcao, ErroApi, ErroSemConexao, lerDadosSalvos, resolverUrl, type ConfigApi } from './api';

const config: ConfigApi = {
  urls: { dados: '/servico/api/paginas/dados/0/', acao: '/servico/api/paginas/acao/0/', csrf: '/servico/api/paginas/csrf/', eu: '/servico/api/paginas/eu/' },
  csrfToken: 'csrf',
  getAuthHeaders: () => ({ Authorization: 'Bearer t' }),
};

function respostaJson(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('resolverUrl', () => {
  it('troca apenas o id final, preservando o prefixo do serviço', () => {
    expect(resolverUrl(config.urls.dados, 42)).toBe('/servico/api/paginas/dados/42/');
  });
});

describe('lerDadosSalvos', () => {
  beforeEach(() => localStorage.clear());

  it('devolve os dados e quando foram salvos', () => {
    localStorage.setItem('pci_bloco_3_pagina=2', JSON.stringify({ ts: 123, dados: { valor: 5 } }));
    expect(lerDadosSalvos(3, new URLSearchParams({ pagina: '2' }))).toEqual({ dados: { valor: 5 }, salvoEm: 123 });
  });

  it('devolve null sem cache ou com cache corrompido', () => {
    expect(lerDadosSalvos(3, new URLSearchParams())).toBeNull();
    localStorage.setItem('pci_bloco_3_', '{quebrado');
    expect(lerDadosSalvos(3, new URLSearchParams())).toBeNull();
  });
});

describe('buscarDadosBloco', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('busca na rede, envia auth e grava no cache', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(respostaJson({ valor: 7 }));
    vi.spyOn(Date, 'now').mockReturnValue(999);

    await expect(buscarDadosBloco(config, 3, new URLSearchParams({ pagina: '2' }))).resolves.toEqual({ valor: 7 });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/servico/api/paginas/dados/3/?pagina=2');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer t');
    expect(lerDadosSalvos(3, new URLSearchParams({ pagina: '2' }))).toEqual({ dados: { valor: 7 }, salvoEm: 999 });
  });

  it('falha de rede vira ErroSemConexao', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(buscarDadosBloco(config, 3, new URLSearchParams())).rejects.toBeInstanceOf(ErroSemConexao);
  });

  it('offline nem tenta a rede', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    await expect(buscarDadosBloco(config, 3, new URLSearchParams())).rejects.toBeInstanceOf(ErroSemConexao);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('timeout vira ErroSemConexao', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise((_, rejeitar) => {
      init!.signal!.addEventListener('abort', () => rejeitar(new DOMException('abortado', 'AbortError')));
    }));
    await expect(buscarDadosBloco(config, 3, new URLSearchParams(), undefined, 10)).rejects.toBeInstanceOf(ErroSemConexao);
  });

  it('não mascara erro do servidor', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(respostaJson({ erro: 'Model fora da whitelist' }, 403));

    const erro = await buscarDadosBloco(config, 3, new URLSearchParams()).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroApi);
    expect((erro as ErroApi).message).toBe('Model fora da whitelist');
  });

  it('cancelamento de fora continua sendo AbortError', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => new Promise((_, rejeitar) => {
      init!.signal!.addEventListener('abort', () => rejeitar(new DOMException('abortado', 'AbortError')));
    }));
    const controle = new AbortController();
    const promessa = buscarDadosBloco(config, 3, new URLSearchParams(), controle.signal);
    controle.abort();

    const erro = await promessa.catch((e: unknown) => e);
    expect(erro).not.toBeInstanceOf(ErroSemConexao);
    expect((erro as Error).name).toBe('AbortError');
  });
});

describe('enviarAcao', () => {
  afterEach(() => vi.restoreAllMocks());

  it('trata o 202 "enfileirado" do SW da app hospedeira como falha', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(respostaJson({ offline: true, queued: true }, 202));
    await expect(enviarAcao(config, 1, 'salvar', {})).rejects.toThrow('não foram enviados');
  });
});

