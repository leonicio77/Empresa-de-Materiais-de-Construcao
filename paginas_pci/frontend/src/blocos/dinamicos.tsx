import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { AvisoCache, Botao, Carregando, Icone, MensagemErro, Vazio, classesBotao } from '../componentes/ui';
import { variaveisDeCor } from '../estilos/cores';
import { useBlocoDados, type EstadoDados } from '../hooks/useBlocoDados';
import type { BlocoDoTipo, DadosKpi, DadosRegistro, DadosTabela, LinkEditar, Variante } from '../tipos';
import estilos from './blocos.module.css';

export const SEM_DATASOURCE = 'Bloco sem datasource ou auto_model configurado.';

/**
 * Trata carregamento/erro de forma uniforme. Enquanto recarrega (paginação,
 * busca), continua exibindo os dados anteriores.
 */
export function ComDados<T>({
  estado,
  carregando,
  children,
}: {
  estado: EstadoDados<T>;
  carregando?: ReactNode;
  children: (dados: T, recarregando: boolean) => ReactNode;
}) {
  if (estado.status === 'erro') return <MensagemErro texto={estado.mensagem} />;
  if (estado.status === 'carregando' && estado.dados === undefined) return carregando ?? <Carregando />;
  return (
    <>
      {children(estado.dados as T, estado.status === 'carregando')}
      {estado.status === 'ok' && estado.salvoEm !== undefined && (
        <AvisoCache salvoEm={estado.salvoEm} atualizando={estado.atualizando} />
      )}
    </>
  );
}

// ── KPI ──

const formatoNumero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

function KpiDinamico({ bloco }: { bloco: BlocoDoTipo<'kpi'> }) {
  const estado = useBlocoDados<DadosKpi>(bloco.id);
  const esqueleto = <span className={estilos.esqueleto} aria-label="Carregando" />;
  return (
    <ComDados estado={estado} carregando={<ValorKpi bloco={bloco}>{esqueleto}</ValorKpi>}>
      {(dados) => <ValorKpi bloco={bloco}>{formatoNumero.format(Number(dados.valor ?? 0))}</ValorKpi>}
    </ComDados>
  );
}

function ValorKpi({ bloco, children }: { bloco: BlocoDoTipo<'kpi'>; children: ReactNode }) {
  const { icone = 'bi-bar-chart', cor, sufixo } = bloco.config;
  return (
    <div className={estilos.kpi} style={variaveisDeCor(cor)}>
      <div className={estilos.kpiIcone}>
        <Icone nome={icone} />
      </div>
      <p className={estilos.kpiValor}>
        {children}
        {sufixo && <span className={estilos.kpiSufixo}>{sufixo}</span>}
      </p>
    </div>
  );
}

export function Kpi({ bloco }: { bloco: BlocoDoTipo<'kpi'> }) {
  if (!bloco.dinamico) return <MensagemErro texto={SEM_DATASOURCE} />;
  return <KpiDinamico bloco={bloco} />;
}

// ── Tabela ──

function Celula({ valor }: { valor: unknown }) {
  if (valor === true) {
    return <span className={estilos.sim}><Icone nome="bi-check-circle" /> Sim</span>;
  }
  if (valor === false) {
    return <span className={estilos.nao}><Icone nome="bi-x-circle" /> Não</span>;
  }
  if (valor === null || valor === undefined || valor === '') {
    return <span className={estilos.nulo}>-</span>;
  }
  return <>{typeof valor === 'object' ? JSON.stringify(valor) : String(valor)}</>;
}

function useDebounce<T>(valor: T, atrasoMs: number): T {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const id = window.setTimeout(() => setAtrasado(valor), atrasoMs);
    return () => window.clearTimeout(id);
  }, [valor, atrasoMs]);
  return atrasado;
}

function TabelaDinamica({ bloco }: { bloco: BlocoDoTipo<'tabela'> }) {
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState('');
  const buscaAplicada = useDebounce(busca.trim(), 350);

  // Nova busca sempre volta para a primeira página.
  useEffect(() => setPagina(1), [buscaAplicada]);

  const params: Record<string, string> = { pagina: String(pagina) };
  if (buscaAplicada) params.busca = buscaAplicada;
  const estado = useBlocoDados<DadosTabela>(bloco.id, params);

  return (
    <>
      {bloco.config.busca && (
        <div className={estilos.busca}>
          <Icone nome="bi-search" />
          <input
            type="search"
            className={estilos.entrada}
            placeholder="Buscar…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label={`Buscar em ${bloco.titulo || 'tabela'}`}
          />
        </div>
      )}
      <ComDados estado={estado}>
        {(dados, recarregando) => (
          <ConteudoTabela dados={dados} recarregando={recarregando} onPagina={setPagina} editar={bloco.config.editar} />
        )}
      </ComDados>
    </>
  );
}

function ConteudoTabela({
  dados,
  recarregando,
  onPagina,
  editar,
}: {
  dados: DadosTabela;
  recarregando: boolean;
  onPagina: (pagina: number) => void;
  editar?: LinkEditar;
}) {
  const linhas = dados.dados ?? [];
  if (linhas.length === 0) return <Vazio />;

  const campos = dados.campos?.length ? dados.campos : Object.keys(linhas[0] ?? {});
  const rotulos = dados.rotulos?.length === campos.length ? dados.rotulos : campos;
  const pagina = dados.pagina ?? 1;
  const totalPaginas = dados.total_paginas ?? 1;
  const total = dados.total ?? linhas.length;

  return (
    <>
      <div className={estilos.tabelaWrapper} aria-busy={recarregando}>
        <table className={estilos.tabela}>
          <thead>
            <tr>
              {rotulos.map((rotulo, i) => <th key={i} scope="col">{rotulo}</th>)}
              {editar && <th scope="col" />}
            </tr>
          </thead>
          <tbody>
            {linhas.map((linha, i) => (
              <tr key={i}>
                {campos.map((campo) => <td key={campo}><Celula valor={linha[campo]} /></td>)}
                {editar && (
                  <td className={estilos.editarCelula}>
                    <a href={`${editar.url}?id=${linha[editar.campo_id] ?? ''}`} className={estilos.editarLink}>
                      <Icone nome={editar.icone ?? 'bi-pencil'} /> {editar.rotulo ?? 'Editar'}
                    </a>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={estilos.paginacao}>
        <span>
          {totalPaginas > 1 ? `Página ${pagina} de ${totalPaginas} · ` : ''}Total: {total}
        </span>
        {totalPaginas > 1 && (
          <div className={estilos.paginacaoBotoes}>
            <Botao variante="secundario" disabled={recarregando || pagina <= 1} onClick={() => onPagina(pagina - 1)}>
              <Icone nome="bi-chevron-left" /> Anterior
            </Botao>
            <Botao
              variante="secundario"
              disabled={recarregando || pagina >= totalPaginas}
              onClick={() => onPagina(pagina + 1)}
            >
              Próxima <Icone nome="bi-chevron-right" />
            </Botao>
          </div>
        )}
      </div>
    </>
  );
}

export function Tabela({ bloco }: { bloco: BlocoDoTipo<'tabela'> }) {
  if (!bloco.dinamico) return <MensagemErro texto={SEM_DATASOURCE} />;
  return <TabelaDinamica bloco={bloco} />;
}

// ── Lista de cards ──

function ListaCardsDinamica({ bloco }: { bloco: BlocoDoTipo<'lista_cards'> }) {
  const estado = useBlocoDados<DadosTabela>(bloco.id);
  return (
    <ComDados estado={estado}>
      {(dados) => {
        const itens = dados.dados ?? [];
        if (itens.length === 0) return <Vazio />;
        const [campoTitulo, campoSubtitulo] = dados.campos?.length ? dados.campos : Object.keys(itens[0] ?? {});
        return (
          <div className={estilos.listaCards}>
            {itens.map((item, i) => {
              const subtitulo = campoSubtitulo ? item[campoSubtitulo] : undefined;
              return (
                <div key={i} className={estilos.itemCard}>
                  <p className={estilos.itemCardTitulo}>
                    {String((campoTitulo && item[campoTitulo]) || 'Sem título')}
                  </p>
                  {subtitulo !== undefined && subtitulo !== null && subtitulo !== '' && (
                    <p className={estilos.itemCardSubtitulo}>{String(subtitulo)}</p>
                  )}
                </div>
              );
            })}
          </div>
        );
      }}
    </ComDados>
  );
}

export function ListaCards({ bloco }: { bloco: BlocoDoTipo<'lista_cards'> }) {
  if (!bloco.dinamico) return <MensagemErro texto={SEM_DATASOURCE} />;
  return <ListaCardsDinamica bloco={bloco} />;
}

// ── Registro (detalhe de um item) ──

const VARIANTES_ACAO = new Set<Variante>(['primario', 'secundario', 'sucesso', 'perigo', 'link']);

/**
 * Só caminhos do próprio site: começa com "/" e o 2º caractere não é outra
 * barra nem barra invertida (o navegador lê "/" + barra invertida + "x.com"
 * como "//x.com", outro domínio).
 */
export function urlDeAcaoSegura(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith('/') && url[1] !== '/' && url[1] !== '\\';
}

function varianteDeAcao(variante?: string): Variante {
  return VARIANTES_ACAO.has(variante as Variante) ? (variante as Variante) : 'secundario';
}

function valorDoCampo(valor: unknown): string {
  if (valor === null || valor === undefined || valor === '') return '—';
  return String(valor);
}

function RegistroDinamico({ bloco }: { bloco: BlocoDoTipo<'registro'> }) {
  const estado = useBlocoDados<DadosRegistro>(bloco.id);
  return (
    <ComDados estado={estado}>
      {(dados) => {
        const campos = dados.campos ?? [];
        if (campos.length === 0) return <Vazio texto="Registro não encontrado." />;
        const acoes = (dados.acoes ?? []).filter((a) => urlDeAcaoSegura(a?.url));
        return (
          <div className={estilos.registro}>
            {dados.titulo && <p className={estilos.registroTitulo}>{dados.titulo}</p>}
            <dl className={estilos.registroCampos}>
              {campos.map((campo, i) => (
                <Fragment key={i}>
                  <dt>{campo.rotulo}</dt>
                  <dd>{valorDoCampo(campo.valor)}</dd>
                </Fragment>
              ))}
            </dl>
            {acoes.length > 0 && (
              <div className={estilos.registroAcoes}>
                {acoes.map((acao, i) => (
                  <a key={i} href={acao.url} className={classesBotao(varianteDeAcao(acao.variante))}>
                    {acao.icone && <Icone nome={acao.icone} />}
                    {acao.rotulo}
                  </a>
                ))}
              </div>
            )}
          </div>
        );
      }}
    </ComDados>
  );
}

export function Registro({ bloco }: { bloco: BlocoDoTipo<'registro'> }) {
  if (!bloco.dinamico) return <MensagemErro texto={SEM_DATASOURCE} />;
  return <RegistroDinamico bloco={bloco} />;
}
