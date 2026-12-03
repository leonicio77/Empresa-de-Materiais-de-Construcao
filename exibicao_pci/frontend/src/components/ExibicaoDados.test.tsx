import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColunaSchema, ExibicaoSchema, FonteDados, Linha, ParametrosConsulta, RespostaDados } from '../types/schema';
import { ErroHttp } from '../dados/consulta';
import { ExibicaoDados } from './ExibicaoDados';

function coluna(parcial: Partial<ColunaSchema> & { name: string }): ColunaSchema {
  return {
    label: parcial.name, tipo: 'texto', ordenavel: true, buscavel: false, filtravel: false,
    filtro: null, totalizar: '', config: {}, opcoes: null, ...parcial,
  };
}

const SCHEMA: ExibicaoSchema = {
  colunas: [
    coluna({ name: 'descricao', label: 'Descrição', buscavel: true }),
    coluna({ name: 'valor', label: 'Valor', tipo: 'decimal', config: { casas: 2 }, totalizar: 'soma', filtravel: true, filtro: 'numero' }),
    coluna({
      name: 'situacao', label: 'Situação', tipo: 'escolha', filtravel: true, filtro: 'escolha',
      opcoes: [{ value: 'A', label: 'Aberto' }, { value: 'P', label: 'Pago' }],
    }),
    coluna({ name: 'fornecedor', label: 'Fornecedor', tipo: 'relacao', ordenavel: false }),
  ],
  busca: true,
  paginacao: 2,
  ordenacao_padrao: '',
  campo_id: 'id',
  exportar: true,
};

const LINHAS: Linha[] = [
  { id: 1, descricao: 'Parafusos', valor: '10.50', situacao: 'Aberto', fornecedor: 'Acme' },
  { id: 2, descricao: 'Porcas', valor: '4.25', situacao: 'Pago', fornecedor: null },
];

function resposta(params: ParametrosConsulta, extra: Partial<RespostaDados> = {}): RespostaDados {
  return {
    linhas: LINHAS, total: 3, pagina: params.pagina, total_paginas: 2, ordenar: params.ordenar,
    totais: { valor: '114.75' }, ...extra,
  };
}

function fonteFalsa(responder: (p: ParametrosConsulta) => RespostaDados | Promise<RespostaDados> = (p) => resposta(p)) {
  const buscar = vi.fn((_url: string, params: ParametrosConsulta) => Promise.resolve(responder(params)));
  return { fonte: { buscar } satisfies FonteDados, buscar };
}

function ultimaConsulta(buscar: ReturnType<typeof fonteFalsa>['buscar']): ParametrosConsulta {
  return buscar.mock.calls.at(-1)![1];
}

function renderizar(props: Partial<Parameters<typeof ExibicaoDados>[0]> = {}) {
  const { fonte, buscar } = fonteFalsa();
  const resultado = render(<ExibicaoDados schema={SCHEMA} dadosUrl="/api/exibicoes/x/dados/" fonte={fonte} {...props} />);
  return { ...resultado, buscar };
}

afterEach(() => vi.restoreAllMocks());

describe('ExibicaoDados', () => {
  it('mostra as linhas formatadas, o total e o rodapé', async () => {
    renderizar();
    expect(await screen.findByText('Parafusos')).toBeInTheDocument();
    const tabela = screen.getByRole('table');
    expect(within(tabela).getByText('10,50')).toBeInTheDocument();
    expect(within(tabela).getByText('—')).toBeInTheDocument(); // FK vazia
    expect(within(tabela).getAllByText('Parafusos')[0]!.closest('td')).toHaveAttribute('data-label', 'Descrição');
    expect(screen.getByText('Página 1 de 2 · Total: 3')).toBeInTheDocument();
    expect(tabela.querySelector('tfoot')).toHaveTextContent('Total: 114,75');
    expect(screen.getByRole('columnheader', { name: /Descrição/ })).toHaveAttribute('aria-sort', 'none');
    expect(screen.getByRole('columnheader', { name: 'Fornecedor' })).not.toHaveAttribute('aria-sort');
  });

  it('ordena pelo cabeçalho: crescente, depois decrescente', async () => {
    const { buscar } = renderizar();
    fireEvent.click(await screen.findByRole('button', { name: /Descrição/ }));
    await waitFor(() => expect(ultimaConsulta(buscar).ordenar).toBe('descricao'));
    await waitFor(() => expect(screen.getByRole('columnheader', { name: /Descrição/ })).toHaveAttribute('aria-sort', 'ascending'));
    fireEvent.click(screen.getByRole('button', { name: /Descrição/ }));
    await waitFor(() => expect(ultimaConsulta(buscar).ordenar).toBe('-descricao'));
    await waitFor(() => expect(screen.getByRole('columnheader', { name: /Descrição/ })).toHaveAttribute('aria-sort', 'descending'));
  });

  it('busca com espera da digitação e volta para a página 1', async () => {
    const { buscar } = renderizar();
    fireEvent.click(await screen.findByRole('button', { name: /Próxima/ }));
    await waitFor(() => expect(ultimaConsulta(buscar).pagina).toBe(2));
    fireEvent.change(screen.getByLabelText('Buscar em dados'), { target: { value: ' par ' } });
    expect(ultimaConsulta(buscar).busca).toBe('');
    await waitFor(() => expect(ultimaConsulta(buscar)).toMatchObject({ busca: 'par', pagina: 1 }));
  });

  it('busca por QR: o texto lido vira a busca (só com busca_qrcode e o leitor do host)', async () => {
    const lerQR = vi.fn(async () => 'porcas');
    const { buscar } = renderizar({ schema: { ...SCHEMA, busca_qrcode: true }, lerQR });
    fireEvent.click(await screen.findByRole('button', { name: 'Buscar lendo QR Code' }));
    await waitFor(() => expect(ultimaConsulta(buscar)).toMatchObject({ busca: 'porcas', pagina: 1 }));
    expect(screen.getByLabelText('Buscar em dados')).toHaveValue('porcas');
  });

  it('sem busca_qrcode ou sem leitor, não há o botão', async () => {
    renderizar({ lerQR: vi.fn() });
    await screen.findByLabelText('Buscar em dados');
    expect(screen.queryByRole('button', { name: 'Buscar lendo QR Code' })).not.toBeInTheDocument();
    cleanup();
    renderizar({ schema: { ...SCHEMA, busca_qrcode: true } });
    await screen.findByLabelText('Buscar em dados');
    expect(screen.queryByRole('button', { name: 'Buscar lendo QR Code' })).not.toBeInTheDocument();
  });

  it('filtros por coluna, com contagem no botão e limpeza', async () => {
    const { buscar } = renderizar();
    const botao = await screen.findByRole('button', { name: 'Filtros' });
    fireEvent.click(botao);
    expect(botao).toHaveAttribute('aria-expanded', 'true');
    fireEvent.change(screen.getByLabelText('Valor: a partir de'), { target: { value: '10' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Situação' }), { target: { value: 'P' } });
    await waitFor(() => expect(ultimaConsulta(buscar).filtros).toEqual({ valor__gte: '10', situacao: 'P' }));
    expect(screen.getByRole('button', { name: 'Filtros (2)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    await waitFor(() => expect(ultimaConsulta(buscar).filtros).toEqual({}));
  });

  it('mostra os dados salvos antes da rede, com o aviso do host', async () => {
    let responder: (r: RespostaDados) => void = () => {};
    const fonte: FonteDados = {
      buscar: () => new Promise((resolve) => { responder = resolve; }),
      lerSalvos: (_url, params) => ({ dados: resposta(params, { linhas: [{ id: 9, descricao: 'Salvo' }] }), salvoEm: 1000 }),
    };
    const renderAviso = vi.fn(({ atualizando }: { atualizando: boolean }) => <p>{atualizando ? 'atualizando' : 'offline'}</p>);
    render(<ExibicaoDados schema={SCHEMA} dadosUrl="/d/" fonte={fonte} renderAviso={renderAviso} />);

    expect(screen.getByText('Salvo')).toBeInTheDocument();
    expect(screen.getByText('atualizando')).toBeInTheDocument();
    await act(async () => responder(resposta({ pagina: 1, busca: '', ordenar: '', filtros: {} })));
    expect(screen.getByText('Parafusos')).toBeInTheDocument();
    expect(screen.queryByText('atualizando')).not.toBeInTheDocument();
  });

  it('sem rede, mantém os dados salvos; sem nada salvo, mostra o erro', async () => {
    const salvos: FonteDados = {
      buscar: () => Promise.reject(new Error('Sem conexão.')),
      lerSalvos: (_u, p) => ({ dados: resposta(p), salvoEm: 1000 }),
    };
    const { unmount } = render(<ExibicaoDados schema={SCHEMA} dadosUrl="/d/" fonte={salvos} />);
    expect(await screen.findByText(/Sem conexão — exibindo dados salvos/)).toBeInTheDocument();
    unmount();

    render(<ExibicaoDados schema={SCHEMA} dadosUrl="/d/" fonte={{ buscar: () => Promise.reject(new Error('Filtro inválido.')) }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Filtro inválido.');
  });

  it('servidor recusou (401/403): os dados salvos saem da tela', async () => {
    const fonte: FonteDados = {
      buscar: () => Promise.reject(new ErroHttp('Sem permissão.', 403)),
      lerSalvos: (_u, p) => ({ dados: resposta(p, { linhas: [{ id: 9, descricao: 'De outro usuário' }] }), salvoEm: 1000 }),
    };
    render(<ExibicaoDados schema={SCHEMA} dadosUrl="/d/" fonte={fonte} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem permissão.');
    expect(screen.queryByText('De outro usuário')).not.toBeInTheDocument();
    expect(screen.queryByText(/dados salvos/)).not.toBeInTheDocument();
  });

  it('recarrega quando a versão muda', async () => {
    const { fonte, buscar } = fonteFalsa();
    const { rerender } = render(<ExibicaoDados schema={SCHEMA} dadosUrl="/d/" fonte={fonte} versao={0} />);
    await screen.findByText('Parafusos');
    const chamadas = buscar.mock.calls.length;
    rerender(<ExibicaoDados schema={SCHEMA} dadosUrl="/d/" fonte={fonte} versao={1} />);
    await waitFor(() => expect(buscar.mock.calls.length).toBe(chamadas + 1));
  });

  it('esconde colunas, lembra no aparelho e nunca esconde a última', async () => {
    const { unmount } = renderizar({ chaveArmazenamento: 'bloco-1' });
    await screen.findByText('Parafusos');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Valor' }));
    expect(screen.queryByRole('columnheader', { name: /Valor/ })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('pci_exibicao_colunas_bloco-1')!)).toEqual(['valor']);
    unmount();

    renderizar({ chaveArmazenamento: 'bloco-1' });
    await screen.findByText('Parafusos');
    expect(screen.queryByRole('columnheader', { name: /Valor/ })).not.toBeInTheDocument();
    for (const nome of ['Descrição', 'Situação']) fireEvent.click(screen.getByRole('checkbox', { name: nome }));
    expect(screen.getByRole('checkbox', { name: 'Fornecedor' })).toBeDisabled();
  });

  it('exportação baixa pela fonte, com a consulta da tela e as colunas visíveis', async () => {
    const exportar = vi.fn(async () =>
      new Response('a;b', { headers: { 'Content-Disposition': 'attachment; filename="x.csv"' } }),
    );
    const criarUrl = vi.fn(() => 'blob:csv');
    Object.assign(URL, { createObjectURL: criarUrl, revokeObjectURL: vi.fn() });
    const clicar = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('x.csv');
      expect(this.href).toBe('blob:csv');
    });
    const { fonte, buscar } = fonteFalsa();
    render(<ExibicaoDados schema={SCHEMA} dadosUrl="/d/" fonte={{ ...fonte, exportar }} exportarUrl="/api/exibicoes/x/exportar/" />);
    await screen.findByText('Parafusos');
    fireEvent.change(screen.getByLabelText('Buscar em dados'), { target: { value: 'par' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Fornecedor' }));
    await waitFor(() => expect(ultimaConsulta(buscar).busca).toBe('par'));

    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    await waitFor(() => expect(clicar).toHaveBeenCalled());
    expect(exportar).toHaveBeenCalledWith('/api/exibicoes/x/exportar/?busca=par&colunas=descricao%2Cvalor%2Csituacao');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('exportação recusada mostra o erro em vez de baixar o JSON', async () => {
    const clicar = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    const exportar = vi.fn(async () => new Response(JSON.stringify({ erro: 'Não autenticado.' }), { status: 401 }));
    const { fonte } = fonteFalsa();
    render(<ExibicaoDados schema={SCHEMA} dadosUrl="/d/" fonte={{ ...fonte, exportar }} exportarUrl="/x/" />);
    await screen.findByText('Parafusos');
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não autenticado.');
    expect(clicar).not.toHaveBeenCalled();
  });

  it('sem exportar no schema, não mostra o botão', async () => {
    renderizar({ schema: { ...SCHEMA, exportar: false }, exportarUrl: '/x/' });
    await screen.findByText('Parafusos');
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).not.toBeInTheDocument();
  });

  it('ações por linha e lista vazia', async () => {
    renderizar({ acoesLinha: (linha) => <a href={`/editar/?id=${String(linha.id)}`}>Editar</a> });
    expect((await screen.findAllByRole('link', { name: 'Editar' }))[1]).toHaveAttribute('href', '/editar/?id=2');

    const { fonte } = fonteFalsa((p) => resposta(p, { linhas: [], total: 0, total_paginas: 1, totais: {} }));
    render(<ExibicaoDados schema={SCHEMA} dadosUrl="/vazio/" fonte={fonte} />);
    expect(await screen.findByText('Nenhum registro encontrado.')).toBeInTheDocument();
  });
});
