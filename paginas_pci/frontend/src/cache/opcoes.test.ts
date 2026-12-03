import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FieldSchema } from '@pci/formulario-dinamico';
import { criarBuscarOpcoes } from './opcoes';

const campo: FieldSchema = {
  name: 'fornecedor',
  type: 'picker',
  label: 'Fornecedor',
  required: true,
  options: null,
  fk: { endpoint: '/s/api/formularios/compra/opcoes/fornecedor/', labelField: 'label' },
  config: {},
};

const OPCOES = [
  { value: 1, label: 'Ação Comercial' },
  { value: 2, label: 'Beta SA' },
];

function respostaJson(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
}

const buscar = () => criarBuscarOpcoes(() => ({ Authorization: 'Bearer t' }));

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('criarBuscarOpcoes', () => {
  it('busca na rede com auth e guarda a lista', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(respostaJson({ opcoes: OPCOES, completo: true }));

    await expect(buscar()(campo, {})).resolves.toEqual({ opcoes: OPCOES, completo: true });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/s/api/formularios/compra/opcoes/fornecedor/');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer t');
    expect(localStorage.getItem('pci_opcoes_/s/api/formularios/compra/opcoes/fornecedor/')).toContain('Beta SA');
  });

  it('com lista guardada, responde na hora e atualiza em segundo plano', async () => {
    localStorage.setItem('pci_opcoes_/s/api/formularios/compra/opcoes/fornecedor/', JSON.stringify({ ts: 1, opcoes: OPCOES, completo: true }));
    let responder: (r: Response) => void = () => {};
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((r) => { responder = r; }));

    await expect(buscar()(campo, {})).resolves.toEqual({ opcoes: OPCOES, completo: true });

    responder(respostaJson({ opcoes: [OPCOES[0]], completo: true }));
    await vi.waitFor(() =>
      expect(localStorage.getItem('pci_opcoes_/s/api/formularios/compra/opcoes/fornecedor/')).not.toContain('Beta SA'),
    );
  });

  it('offline e sem nada guardado, falha', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(buscar()(campo, {})).rejects.toThrow();
  });

  it('sem rede, a busca filtra o que está guardado, sem acento nem caixa', async () => {
    localStorage.setItem('pci_opcoes_/s/api/formularios/compra/opcoes/fornecedor/', JSON.stringify({ ts: 1, opcoes: OPCOES, completo: true }));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(buscar()(campo, { busca: 'acao' })).resolves.toEqual({ opcoes: [OPCOES[0]], completo: false });
  });

  it('opções já vistas numa busca servem offline (rótulo por id)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(respostaJson({ opcoes: [OPCOES[1]], completo: false }));
    await buscar()(campo, { busca: 'beta' });

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(buscar()(campo, { ids: ['2'] })).resolves.toEqual({ opcoes: [OPCOES[1]], completo: false });
  });

  it('atributos das opções (condições com via) ficam guardados e servem offline', async () => {
    const comAtributos = [{ value: 1, label: 'Arroz', atributos: { unidade__sigla: 'kg' } }];
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(respostaJson({ opcoes: comAtributos, completo: true }));
    await buscar()(campo, {});

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(buscar()(campo, { ids: ['1'] })).resolves.toEqual({ opcoes: comAtributos, completo: false });
  });

  it('lista guardada antiga (sem atributos) cede para a opção vista depois', async () => {
    localStorage.setItem('pci_opcoes_/s/api/formularios/compra/opcoes/fornecedor/', JSON.stringify({ ts: 1, opcoes: OPCOES, completo: true }));
    const nova = { value: 2, label: 'Beta SA', atributos: { pais: 'BR' } };
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(respostaJson({ opcoes: [nova], completo: false }));
    await buscar()(campo, { ids: ['2'] });

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(buscar()(campo, { ids: ['2'] })).resolves.toEqual({ opcoes: [nova], completo: false });
    await expect(buscar()(campo, { busca: 'a' })).resolves.toEqual({ opcoes: [OPCOES[0], nova], completo: false });
  });

  it('pedidos iguais ao mesmo tempo viram uma requisição', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => respostaJson({ opcoes: OPCOES, completo: true }));
    const b = buscar();

    await Promise.all([b(campo, {}), b(campo, {})]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
