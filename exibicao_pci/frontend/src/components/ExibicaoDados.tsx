import { useState, type ReactNode } from 'react';
import { baixarCsv, comQuery, fontePadrao, paramsParaExportacao } from '../dados/consulta';
import { useColunasVisiveis } from '../hooks/useColunasVisiveis';
import { useExibicao, type EstadoExibicao } from '../hooks/useExibicao';
import type { ExibicaoSchema, FonteDados, Linha } from '../types/schema';
import { Busca } from './Busca';
import { cx } from './classes';
import { Filtros } from './Filtros';
import { Paginacao } from './Paginacao';
import { SeletorColunas } from './SeletorColunas';
import { Tabela } from './Tabela';

export interface InfoCache {
  salvoEm: number;
  atualizando: boolean;
}

export interface ExibicaoDadosProps {
  schema: ExibicaoSchema;
  /** GET das linhas (ExibicaoEmbutida.dados_url). */
  dadosUrl: string;
  /** Padrão: fetch simples. O host injeta uma fonte com cache offline (como o buscarOpcoes do DynamicForm). */
  fonte?: FonteDados;
  /** Mudou = recarrega (o paginas_pci passa versaoDados: um formulário da página enviou dados). */
  versao?: number;
  /** Conteúdo da última coluna de cada linha, ex.: link "Editar" (quem embute resolve a URL). */
  acoesLinha?: (linha: Linha) => ReactNode;
  /** Aviso de dados vindos do aparelho. Padrão: uma linha de texto. */
  renderAviso?: (info: InfoCache) => ReactNode;
  /** GET do CSV (ExibicaoEmbutida.exportar_url), baixado por `fonte.exportar`; só aparece com `schema.exportar`. */
  exportarUrl?: string;
  /** Deixa o usuário esconder colunas (lembrado no aparelho). Padrão: true. */
  escolherColunas?: boolean;
  /** Chave das preferências no aparelho (colunas escondidas). Padrão: dadosUrl. */
  chaveArmazenamento?: string;
  className?: string;
  /** Prefixo dos ids — necessário com mais de uma exibição na página. */
  idPrefix?: string;
  /** Nome para leitores de tela (busca, tabela). */
  titulo?: string;
  /** Abre o leitor de QR Code de quem embute; texto lido ou null. Com `schema.busca_qrcode`. */
  lerQR?: () => Promise<string | null>;
}

function AvisoPadrao({ atualizando }: InfoCache) {
  return (
    <p className="pci-exibicao-aviso" role="status">
      {atualizando ? 'Exibindo dados salvos no aparelho — atualizando…' : 'Sem conexão — exibindo dados salvos no aparelho.'}
    </p>
  );
}

function aviso(estado: EstadoExibicao, renderAviso: (info: InfoCache) => ReactNode): ReactNode {
  if (estado.status !== 'ok' || estado.salvoEm === undefined) return null;
  return renderAviso({ salvoEm: estado.salvoEm, atualizando: estado.atualizando });
}

/**
 * Tabela de dados de uma exibição do exibicao_pci: busca, filtros por
 * coluna, ordenação, paginação, totais, colunas escolhidas pelo usuário e
 * exportação CSV. Não importa CSS: as classes `pci-exibicao-*` são
 * estáveis e o visual fica com quem embute.
 */
export function ExibicaoDados({
  schema,
  dadosUrl,
  fonte = fontePadrao,
  versao = 0,
  acoesLinha,
  renderAviso = AvisoPadrao,
  exportarUrl,
  escolherColunas = true,
  chaveArmazenamento,
  className,
  idPrefix = '',
  titulo = 'dados',
  lerQR,
}: ExibicaoDadosProps) {
  const exibicao = useExibicao({ dadosUrl, schema, fonte, versao });
  const [colunas, alternarColuna] = useColunasVisiveis(schema.colunas, chaveArmazenamento ?? dadosUrl);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [erroExportar, setErroExportar] = useState('');
  const { estado } = exibicao;

  const filtraveis = schema.colunas.filter((c) => c.filtravel && c.filtro);
  const qtdFiltros = Object.values(exibicao.filtros).filter((v) => v.trim()).length;
  const mostrarSeletor = escolherColunas && schema.colunas.length > 1;
  const linkExportar =
    exportarUrl && schema.exportar
      ? comQuery(
          exportarUrl,
          // Só restringe as colunas do CSV se o usuário escondeu alguma.
          paramsParaExportacao(exibicao.consulta, colunas.length < schema.colunas.length ? colunas.map((c) => c.name) : []),
        )
      : null;
  const idFiltros = `${idPrefix}filtros`;

  async function exportar(url: string) {
    setExportando(true);
    setErroExportar('');
    try {
      await baixarCsv(fonte, url);
    } catch (erro) {
      setErroExportar(erro instanceof Error ? erro.message : 'Falha ao exportar.');
    } finally {
      setExportando(false);
    }
  }
  const dados = estado.status === 'erro' ? undefined : estado.dados;

  return (
    <div className={cx('pci-exibicao', className)}>
      {(schema.busca || filtraveis.length > 0 || mostrarSeletor || linkExportar) && (
        <div className="pci-exibicao-barra">
          {schema.busca && (
            <Busca
              id={`${idPrefix}busca`}
              valor={exibicao.busca}
              rotulo={`Buscar em ${titulo}`}
              onChange={exibicao.setBusca}
              lerQR={schema.busca_qrcode ? lerQR : undefined}
            />
          )}
          {filtraveis.length > 0 && (
            <button
              type="button"
              className="pci-exibicao-botao"
              aria-expanded={filtrosAbertos}
              aria-controls={idFiltros}
              onClick={() => setFiltrosAbertos((aberto) => !aberto)}
            >
              Filtros{qtdFiltros > 0 ? ` (${qtdFiltros})` : ''}
            </button>
          )}
          {mostrarSeletor && <SeletorColunas colunas={schema.colunas} visiveis={colunas} onAlternar={alternarColuna} />}
          {linkExportar && (
            // Botão, não <a download>: o GET vai pela fonte, com a mesma autenticação dos dados.
            <button
              type="button"
              className="pci-exibicao-botao"
              disabled={exportando}
              aria-busy={exportando}
              onClick={() => void exportar(linkExportar)}
            >
              {exportando ? 'Exportando…' : 'Exportar CSV'}
            </button>
          )}
        </div>
      )}

      {filtrosAbertos && (
        <Filtros
          id={idFiltros}
          colunas={filtraveis}
          idPrefix={idPrefix}
          valores={exibicao.filtros}
          onChange={exibicao.definirFiltro}
          onLimpar={exibicao.limparFiltros}
        />
      )}

      {erroExportar && (
        <p className="pci-exibicao-erro" role="alert">
          {erroExportar}
        </p>
      )}
      {estado.status === 'erro' && (
        <p className="pci-exibicao-erro" role="alert">
          {estado.mensagem}
        </p>
      )}
      {estado.status === 'carregando' && !dados && (
        <p className="pci-exibicao-carregando" role="status">
          Carregando…
        </p>
      )}
      {dados && (
        <>
          {dados.linhas.length === 0 ? (
            <p className="pci-exibicao-vazio">Nenhum registro encontrado.</p>
          ) : (
            <Tabela
              colunas={colunas}
              dados={dados}
              campoId={schema.campo_id}
              recarregando={estado.status === 'carregando'}
              acoesLinha={acoesLinha}
              onOrdenar={(nome) => exibicao.alternarOrdenacao(nome, dados.ordenar)}
            />
          )}
          {aviso(estado, renderAviso)}
          <Paginacao dados={dados} recarregando={estado.status === 'carregando'} onPagina={exibicao.irParaPagina} />
        </>
      )}
    </div>
  );
}
