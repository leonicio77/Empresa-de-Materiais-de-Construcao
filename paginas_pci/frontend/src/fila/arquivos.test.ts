import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRECISA_INTERNET, enviarComArquivos, erroDoEnvioComArquivo, temArquivo } from './arquivos';

afterEach(() => vi.restoreAllMocks());

const nota = () => new File(['<nfe/>'], 'nota.xml', { type: 'text/xml' });

describe('temArquivo', () => {
  it('só com File no primeiro nível', () => {
    expect(temArquivo({ a: 1, b: 'x' })).toBe(false);
    expect(temArquivo({ a: nota() })).toBe(true);
  });
});

describe('enviarComArquivos', () => {
  it('manda multipart: valores em _dados e cada arquivo na parte do campo', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).endsWith('/csrf/')) return new Response(JSON.stringify({ csrf: 'tok' }));
      return new Response(JSON.stringify({ criados: 2 }), { status: 201 });
    });
    const arquivo = nota();
    const desfecho = await enviarComArquivos('/api/formularios/x/submit/', '/csrf/', { descricao: 'N', arquivo }, { 'X-A': '1' });

    expect(desfecho).toEqual({ tipo: 'enviado', resposta: { criados: 2 } });
    const [, init] = fetchMock.mock.calls[1]!;
    const corpo = init!.body as FormData;
    expect(JSON.parse(corpo.get('_dados') as string)).toEqual({ descricao: 'N' });
    expect(corpo.get('arquivo')).toBeInstanceOf(File);
    const headers = init!.headers as Record<string, string>;
    expect(headers['X-CSRFToken']).toBe('tok');
    expect(headers['X-A']).toBe('1');
    expect(headers['Content-Type']).toBeUndefined(); // o navegador põe o boundary
  });

  it('falha de rede vira pendente (não foi enviado)', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    expect((await enviarComArquivos('/u/', '/csrf/', { arquivo: nota() })).tipo).toBe('pendente');
  });
});

describe('erroDoEnvioComArquivo', () => {
  it('nada fica na fila: cada desfecho vira uma mensagem para a pessoa', () => {
    expect(erroDoEnvioComArquivo({ tipo: 'pendente', mensagem: 'x' })).toBe(PRECISA_INTERNET);
    expect(erroDoEnvioComArquivo({ tipo: 'requer_login', mensagem: 'x' })).toMatch(/sessão expirou/);
    expect(erroDoEnvioComArquivo({ tipo: 'erro', mensagem: 'Arquivo inválido' })).toBe('Arquivo inválido');
  });
});
