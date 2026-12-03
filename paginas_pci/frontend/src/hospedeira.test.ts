import { afterEach, describe, expect, it, vi } from 'vitest';
import { avisarEnfileirado } from './hospedeira';

const envio = { formulario: 'gp-nova-movimentacao', chave: 'c-1', dados: { setor: 1 } };

afterEach(() => {
  delete window.PaginasPCI;
  vi.restoreAllMocks();
});

describe('avisarEnfileirado', () => {
  it('sem gancho: nada, e não busca rótulos', async () => {
    const rotulos = vi.fn(async () => ({}));
    expect(await avisarEnfileirado(envio, rotulos)).toBeNull();
    expect(rotulos).not.toHaveBeenCalled();
  });

  it('chama o gancho com os rótulos e devolve o destino', async () => {
    const aoEnfileirar = vi.fn(async () => ({ destino_offline: '/gp/p/aparelho/?abrir=c-1' }));
    window.PaginasPCI = { aoEnfileirar };
    const destino = await avisarEnfileirado(envio, async () => ({ setor: 'Horta' }));
    expect(aoEnfileirar).toHaveBeenCalledWith({ ...envio, rotulos: { setor: 'Horta' } });
    expect(destino).toBe('/gp/p/aparelho/?abrir=c-1');
  });

  it('gancho sem resposta ou com destino inválido: null', async () => {
    for (const resposta of [undefined, {}, { destino_offline: '' }, { destino_offline: 3 }]) {
      window.PaginasPCI = { aoEnfileirar: () => resposta as never };
      expect(await avisarEnfileirado(envio, async () => ({}))).toBeNull();
    }
  });

  it('erro no gancho ou nos rótulos não propaga (o envio já está na fila)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.PaginasPCI = { aoEnfileirar: () => { throw new Error('quebrou'); } };
    expect(await avisarEnfileirado(envio, async () => ({}))).toBeNull();
    window.PaginasPCI = { aoEnfileirar: vi.fn() };
    expect(await avisarEnfileirado(envio, async () => { throw new Error('rede'); })).toBeNull();
    expect(log).toHaveBeenCalledTimes(2);
  });
});
