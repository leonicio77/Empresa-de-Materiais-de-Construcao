import { useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Casca } from '../casca/Casca';
import { useSincronizarFila } from '../hooks/useFila';
import type { DadosPagina, Secao as TipoSecao } from '../tipos';
import { AvisoCorrecao } from './AvisoCorrecao';
import { Bloco } from './Bloco';
import { classes } from './ui';
import estilos from './Pagina.module.css';

const CHAVE_ABA = 'pci_aba_';

function abaGuardada(secaoId: number, total: number): number {
  try {
    const aba = Number(sessionStorage.getItem(CHAVE_ABA + secaoId) ?? 0);
    return aba >= 0 && aba < total ? aba : 0;
  } catch {
    return 0;
  }
}

/**
 * Seção "abas": um bloco por aba, com o título do bloco. A aba escolhida
 * fica na sessão (voltar à página volta a ela). Um bloco só é montado
 * quando a aba é aberta, e continua montado (escondido) depois, para não
 * buscar de novo nem perder a busca e a página da tabela.
 */
function Abas({ secao }: { secao: TipoSecao }) {
  const [ativa, setAtiva] = useState(() => abaGuardada(secao.id, secao.blocos.length));
  const [abertas, setAbertas] = useState(() => new Set([ativa]));
  const idAba = (i: number) => `pci-aba-${secao.id}-${i}`;
  const idPainel = (i: number) => `pci-painel-${secao.id}-${i}`;

  function escolher(i: number) {
    setAtiva(i);
    setAbertas((atuais) => (atuais.has(i) ? atuais : new Set([...atuais, i])));
    try {
      sessionStorage.setItem(CHAVE_ABA + secao.id, String(i));
    } catch {
      // Storage bloqueado: só não lembra a aba.
    }
  }

  function teclado(evento: KeyboardEvent<HTMLButtonElement>) {
    const passo = evento.key === 'ArrowRight' ? 1 : evento.key === 'ArrowLeft' ? -1 : 0;
    if (!passo) return;
    evento.preventDefault();
    const proxima = (ativa + passo + secao.blocos.length) % secao.blocos.length;
    escolher(proxima);
    document.getElementById(idAba(proxima))?.focus();
  }

  return (
    <>
      <div className={estilos.abas} role="tablist" aria-label={secao.titulo || undefined}>
        {secao.blocos.map((bloco, i) => (
          <button
            key={bloco.id}
            id={idAba(i)}
            type="button"
            role="tab"
            aria-selected={i === ativa}
            aria-controls={idPainel(i)}
            tabIndex={i === ativa ? 0 : -1}
            className={classes(estilos.aba, i === ativa && estilos.abaAtiva)}
            onClick={() => escolher(i)}
            onKeyDown={teclado}
          >
            {bloco.titulo || `Aba ${i + 1}`}
          </button>
        ))}
      </div>
      {secao.blocos.map((bloco, i) => (
        <div key={bloco.id} id={idPainel(i)} role="tabpanel" aria-labelledby={idAba(i)} hidden={i !== ativa}>
          {abertas.has(i) && <Bloco bloco={bloco} />}
        </div>
      ))}
    </>
  );
}

/**
 * Até 2 colunas, o layout é mantido a partir do tablet; com 3 ou mais, o
 * tablet mostra 2 colunas iguais. No celular tudo empilha (ver CSS).
 */
function Secao({ secao }: { secao: TipoSecao }) {
  const grid = secao.colunas.map((c) => `minmax(0, ${c}fr)`).join(' ');
  return (
    <section className={classes(estilos.secao, secao.css_classes)} data-secao-id={secao.id}>
      {secao.titulo && (
        <header className={estilos.secaoCabecalho}>
          <h2>{secao.titulo}</h2>
          {secao.subtitulo && <p>{secao.subtitulo}</p>}
        </header>
      )}
      {secao.abas && secao.blocos.length > 0 ? (
        <Abas secao={secao} />
      ) : (
        <div
          className={classes(estilos.grid, secao.colunas.length > 2 && estilos.gridLargo)}
          style={{ '--pci-grid': grid } as CSSProperties}
        >
          {secao.blocos.map((bloco) => (
            <Bloco key={bloco.id} bloco={bloco} />
          ))}
        </div>
      )}
    </section>
  );
}

export function Pagina({ dados }: { dados: DadosPagina }) {
  useSincronizarFila();
  const { aplicacao, pagina, menus, secoes } = dados;
  return (
    <Casca aplicacao={aplicacao} pagina={pagina} menus={menus} offlineDias={dados.offline_dias}>
      <div className={estilos.conteudo}>
        <header className={estilos.cabecalho}>
          {/* O título visível fica na barra de topo; o h1 continua para leitores de tela. */}
          <h1 className={estilos.somenteLeitor}>{pagina.titulo}</h1>
          {pagina.meta_description && <p>{pagina.meta_description}</p>}
        </header>

        <AvisoCorrecao secoes={secoes} />

        {secoes.map((secao) => (
          <Secao key={secao.id} secao={secao} />
        ))}
      </div>
    </Casca>
  );
}
