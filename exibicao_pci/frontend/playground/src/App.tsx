import { ExibicaoDados, type ExibicaoSchema, type FonteDados, type Linha } from '@pci/exibicao-dados';

const schema: ExibicaoSchema = {
  colunas: [
    { name: 'descricao', label: 'Descrição', tipo: 'texto', ordenavel: true, buscavel: true, filtravel: false, filtro: null, totalizar: 'contagem', config: {}, opcoes: null },
    { name: 'fornecedor', label: 'Fornecedor', tipo: 'relacao', ordenavel: false, buscavel: false, filtravel: false, filtro: null, totalizar: '', config: {}, opcoes: null },
    {
      name: 'situacao', label: 'Situação', tipo: 'escolha', ordenavel: true, buscavel: false, filtravel: true, filtro: 'escolha',
      totalizar: '', config: {}, opcoes: [{ value: 'A', label: 'Aberto' }, { value: 'P', label: 'Pago' }],
    },
    { name: 'valor', label: 'Valor', tipo: 'moeda', ordenavel: true, buscavel: false, filtravel: true, filtro: 'numero', totalizar: 'soma', config: {}, opcoes: null },
    { name: 'vencimento', label: 'Vencimento', tipo: 'data', ordenavel: true, buscavel: false, filtravel: true, filtro: 'data', totalizar: '', config: {}, opcoes: null },
    { name: 'conferido', label: 'Conferido', tipo: 'booleano', ordenavel: true, buscavel: false, filtravel: true, filtro: 'booleano', totalizar: '', config: {}, opcoes: null },
  ],
  busca: true,
  paginacao: 5,
  ordenacao_padrao: '-vencimento',
  campo_id: 'id',
  exportar: false,
};

const ROTULO_SITUACAO: Record<string, string> = { A: 'Aberto', P: 'Pago' };

const registros = Array.from({ length: 23 }, (_, i) => ({
  id: i + 1,
  descricao: ['Parafusos', 'Porcas', 'Arruelas', 'Rebites', 'Buchas'][i % 5] + ` lote ${i + 1}`,
  fornecedor: i % 4 === 0 ? null : ['Acme', 'Beta', 'Gama'][i % 3],
  situacao: i % 3 === 0 ? 'P' : 'A',
  valor: (12.5 * (i + 1)).toFixed(2),
  vencimento: `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
  conferido: i % 2 === 0,
}));

/** Imita o exibicao_pci/consulta.py em memória: busca, filtros, ordenação, totais e paginação. */
const fonteEmMemoria: FonteDados = {
  async buscar(_url, params) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    let linhas = registros.filter((r) => !params.busca || r.descricao.toLowerCase().includes(params.busca.toLowerCase()));
    for (const [chave, valor] of Object.entries(params.filtros)) {
      const [campo, op] = chave.split('__') as [keyof (typeof registros)[number], string | undefined];
      linhas = linhas.filter((r) => {
        const atual = r[campo];
        if (op === 'gte') return String(atual) >= valor || Number(atual) >= Number(valor);
        if (op === 'lte') return String(atual) <= valor || Number(atual) <= Number(valor);
        return String(atual) === valor;
      });
    }
    const ordenar = params.ordenar || schema.ordenacao_padrao;
    const campo = ordenar.replace(/^-/, '') as keyof (typeof registros)[number];
    const sinal = ordenar.startsWith('-') ? -1 : 1;
    linhas = [...linhas].sort((a, b) => (String(a[campo]) > String(b[campo]) ? sinal : -sinal));

    const porPagina = schema.paginacao;
    const totalPaginas = Math.max(1, Math.ceil(linhas.length / porPagina));
    const pagina = Math.min(params.pagina, totalPaginas);
    const soma = linhas.reduce((t, r) => t + Number(r.valor), 0);
    return {
      linhas: linhas.slice((pagina - 1) * porPagina, pagina * porPagina).map(
        (r): Linha => ({ ...r, situacao: ROTULO_SITUACAO[r.situacao] }),
      ),
      total: linhas.length,
      pagina,
      total_paginas: totalPaginas,
      ordenar,
      totais: { descricao: linhas.length, valor: soma.toFixed(2) },
    };
  },
};

export function App() {
  return (
    <div style={{ maxWidth: 960, margin: '2rem auto', fontFamily: 'system-ui, sans-serif', padding: '0 1rem' }}>
      <h1>ExibicaoDados — Playground</h1>
      <style>{`
        .pci-exibicao-barra { display: flex; gap: .5rem; flex-wrap: wrap; margin-bottom: .75rem; }
        .pci-exibicao-filtros { display: flex; gap: 1rem; flex-wrap: wrap; border: 1px solid #ddd; padding: .75rem; margin: 0 0 .75rem; }
        .pci-exibicao-filtro { display: flex; flex-direction: column; gap: .25rem; }
        .pci-exibicao-tabela { width: 100%; border-collapse: collapse; }
        .pci-exibicao-tabela th, .pci-exibicao-tabela td { text-align: left; padding: .4rem .6rem; border-bottom: 1px solid #eee; }
        .pci-exibicao-ordenar { all: unset; cursor: pointer; font-weight: 600; }
        .pci-exibicao-paginacao { display: flex; justify-content: space-between; margin-top: .75rem; }
        .pci-exibicao-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
        .pci-exibicao-colunas-lista { position: absolute; background: white; border: 1px solid #ddd; padding: .5rem; display: grid; }
      `}</style>
      <ExibicaoDados
        schema={schema}
        dadosUrl="/memoria/"
        fonte={fonteEmMemoria}
        titulo="lançamentos"
        acoesLinha={(linha) => <a href={`#editar-${String(linha.id)}`}>Editar</a>}
      />
    </div>
  );
}
