import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { donoAtual } from '../cache/dono';
import { useEstadoPreparo } from '../cache/preparo';
import { Folha } from '../componentes/Folha';
import { Pendencias } from '../componentes/Pendencias';
import { Carregando, Icone, MensagemErro, classes, formatarIdade } from '../componentes/ui';
import { usePaginas } from '../contexto';
import type { Aplicacao, Contexto, Eu, ItemMenu, Menu, Menus, PaginaResumo } from '../tipos';
import { COLUNAS_DA_BARRA, COLUNA_REGISTRAR, URL_DE_GRUPO, atalhosCelular, distribuirBarra, filtrarMenu } from './menu';
import { MENSAGEM_PORTAO, decidirPortao } from './portao';
import { useEstadoEu } from './useEu';
import estilos from './Casca.module.css';

type FolhaAberta = 'registrar' | 'mais' | 'contexto' | null;

const TITULO_DA_FOLHA: Record<NonNullable<FolhaAberta>, string> = {
  registrar: 'Registrar',
  mais: 'Menu',
  contexto: 'Trocar',
};

function atributosLink(item: ItemMenu) {
  return item.externo ? { target: '_blank', rel: 'noopener noreferrer' } : {};
}

/** Posição na grade de 5 colunas da barra (celular); a coluna lateral ignora (--coluna). */
function naColuna(coluna: number): CSSProperties {
  return { '--coluna': coluna } as CSSProperties;
}

function Atalho({ item, coluna }: { item: ItemMenu; coluna: number }) {
  return (
    <a
      style={naColuna(coluna)}
      href={item.url}
      {...atributosLink(item)}
      className={classes(estilos.atalho, item.ativo && estilos.ativo)}
      aria-current={item.ativo ? 'page' : undefined}
    >
      <Icone nome={item.icone || 'bi-circle'} />
      <span>{item.titulo}</span>
    </a>
  );
}

function LinhaLink({ item }: { item: ItemMenu }) {
  return (
    <a
      href={item.url}
      {...atributosLink(item)}
      className={classes(estilos.linha, item.ativo && estilos.ativo)}
      aria-current={item.ativo ? 'page' : undefined}
    >
      {item.icone && <Icone nome={item.icone} />}
      <span>{item.titulo}</span>
      {item.externo && <Icone nome="bi-box-arrow-up-right" className={estilos.externo} />}
    </a>
  );
}

/** Menu em lista: item com link vira linha; grupo vira cabeçalho com os filhos embaixo. */
function ListaMenu({ menu }: { menu: Menu }) {
  return (
    <ul className={estilos.lista}>
      {menu.itens.map((item) => (
        <li key={`${item.titulo}-${item.url}`}>
          {item.url === URL_DE_GRUPO ? <p className={estilos.grupo}>{item.titulo}</p> : <LinhaLink item={item} />}
          {item.sub_itens.length > 0 && (
            <ul className={estilos.lista}>
              {item.sub_itens.map((sub) => (
                <li key={`${sub.titulo}-${sub.url}`}>
                  <LinhaLink item={sub} />
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

function ListaContexto({ contexto }: { contexto: Contexto }) {
  return (
    <ul className={estilos.lista}>
      {contexto.opcoes.map((opcao) => (
        <li key={opcao.url}>
          <a href={opcao.url} className={classes(estilos.linha, opcao.ativo && estilos.ativo)} aria-current={opcao.ativo ? 'true' : undefined}>
            <span>{opcao.rotulo}</span>
            {opcao.ativo && <Icone nome="bi-check-lg" className={estilos.externo} />}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Se o aparelho já guardou o que precisa para usar sem internet (cache/preparo.ts). */
function SemInternet() {
  const preparo = useEstadoPreparo();
  if (!preparo) return null;
  const texto = preparo.ts === 0
    ? 'Preparando para usar sem internet…'
    : `Pronto para usar sem internet (atualizado ${formatarIdade(preparo.ts)})`;
  return (
    <p className={classes(estilos.linha, estilos.preparo)} role="status">
      <Icone nome={preparo.ts === 0 ? 'bi-arrow-repeat' : 'bi-cloud-check'} />
      <span>{texto}</span>
    </p>
  );
}

function Conta({ eu }: { eu: Eu }) {
  return (
    <>
      <p className={estilos.grupo}>Conta</p>
      <p className={classes(estilos.linha, estilos.nome)}>
        <Icone nome="bi-person-circle" />
        <span>{eu.nome}</span>
      </p>
      <SemInternet />
      {eu.url_sair && (
        <a href={eu.url_sair} className={classes(estilos.linha, estilos.sair)}>
          <Icone nome="bi-box-arrow-right" />
          <span>Sair</span>
        </a>
      )}
    </>
  );
}

/** Volta para a página anterior do próprio app; sem ela, para o início da aplicação. */
function voltar(urlInicio: string) {
  const veioDoApp = document.referrer.startsWith(window.location.origin);
  if (veioDoApp && window.history.length > 1) window.history.back();
  else window.location.assign(urlInicio);
}

interface PropsCasca {
  aplicacao: Aplicacao;
  pagina: PaginaResumo;
  menus: Menus;
  /** Dias que a cópia das permissões vale offline (PAGINAS_PCI_OFFLINE_DIAS; 0 = sem limite). */
  offlineDias?: number;
  children: ReactNode;
}

const OFFLINE_DIAS_PADRAO = 7;

/**
 * Casca de celular: barra de topo, barra inferior (atalhos, "Registrar",
 * "Mais") e folhas. A partir de 768px a barra inferior vira coluna à
 * esquerda. O menu vem inteiro no HTML e é filtrado com os dados de
 * /api/paginas/eu/ (ver especificação: planos/casca-paginas-pci.md).
 */
export function Casca({ aplicacao, pagina, menus, offlineDias = OFFLINE_DIAS_PADRAO, children }: PropsCasca) {
  const { api } = usePaginas();
  const { modo } = pagina;
  // Impressão não tem menu nem conta: só consulta a API do usuário para o portão.
  const consultarUsuario =
    Boolean(pagina.permissao) || (modo !== 'impressao' && (!pagina.publica || donoAtual(api.getAuthHeaders()) !== ''));
  const estadoEu = useEstadoEu(consultarUsuario);
  const { eu } = estadoEu;
  // Página com permissão guardada no aparelho: os blocos só montam (e só leem
  // dados salvos) depois de a permissão ser conferida (ver casca/portao.ts).
  const portao = decidirPortao(pagina.permissao, estadoEu, offlineDias);
  const conteudo =
    portao === 'liberado' ? children
      : portao === 'aguardando' ? <Carregando />
        : <MensagemErro texto={MENSAGEM_PORTAO[portao]} />;
  const principal = useMemo(() => filtrarMenu(menus.principal, eu), [menus.principal, eu]);
  const registrar = useMemo(() => filtrarMenu(menus.registrar, eu), [menus.registrar, eu]);
  const [folha, setFolha] = useState<FolhaAberta>(null);
  const fechar = () => setFolha(null);

  if (modo === 'impressao') return <>{conteudo}</>;

  const temRegistrar = registrar.itens.length > 0;
  const { esquerda, direita } = distribuirBarra(atalhosCelular(principal), temRegistrar);
  const comBarra = modo === 'normal';
  const comVoltar = modo === 'foco' || modo === 'tela_cheia';
  // Uma folha só: trocar de "Mais" para "Trocar" muda o conteúdo, sem fechar
  // nem mexer no histórico. Sem contexto (dados do usuário sumiram), não há o que trocar.
  // Contexto sem opções é só um rótulo: não há o que trocar.
  const podeTrocar = (eu?.contexto?.opcoes.length ?? 0) > 0;
  const folhaAberta: FolhaAberta = folha === 'contexto' && !podeTrocar ? null : folha;

  return (
    <div className={classes(estilos.casca, comBarra && estilos.comBarra, modo === 'foco' && estilos.foco)}>
      <header className={classes(estilos.topo, modo === 'tela_cheia' && estilos.topoFlutuante)}>
        {comVoltar ? (
          <button type="button" className={estilos.botaoIcone} onClick={() => voltar(aplicacao.url_inicio)} aria-label="Voltar">
            <Icone nome="bi-arrow-left" />
          </button>
        ) : (
          <a href={aplicacao.url_inicio} className={estilos.botaoIcone} aria-label={aplicacao.nome}>
            <Icone nome={aplicacao.icone} />
          </a>
        )}
        {modo !== 'tela_cheia' && <span className={estilos.titulo}>{pagina.titulo}</span>}
        {comBarra && eu?.contexto && (podeTrocar ? (
          <button type="button" className={estilos.contexto} onClick={() => setFolha('contexto')} aria-haspopup="dialog">
            <span>{eu.contexto.rotulo}</span>
            <Icone nome="bi-chevron-down" />
          </button>
        ) : (
          <span className={estilos.contexto}>
            <span>{eu.contexto.rotulo}</span>
          </span>
        ))}
        {modo !== 'tela_cheia' && <Pendencias />}
      </header>

      {comBarra && (
        <nav className={estilos.barra} aria-label="Navegação principal">
          {esquerda.map((item, i) => <Atalho key={`${item.titulo}-${item.url}`} item={item} coluna={i + 1} />)}
          {temRegistrar && (
            <button type="button" className={estilos.registrar} style={naColuna(COLUNA_REGISTRAR)} onClick={() => setFolha('registrar')} aria-haspopup="dialog">
              <Icone nome="bi-plus-lg" />
              <span>Registrar</span>
            </button>
          )}
          {direita.map((item, i) => <Atalho key={`${item.titulo}-${item.url}`} item={item} coluna={COLUNA_REGISTRAR + 1 + i} />)}
          <button type="button" className={classes(estilos.atalho, estilos.mais)} style={naColuna(COLUNAS_DA_BARRA)} onClick={() => setFolha('mais')} aria-haspopup="dialog">
            <Icone nome="bi-list" />
            <span>Mais</span>
          </button>
        </nav>
      )}

      <main className={estilos.conteudo}>{conteudo}</main>

      <Folha aberta={folhaAberta !== null} aoFechar={fechar} titulo={folhaAberta ? TITULO_DA_FOLHA[folhaAberta] : ''}>
        {folhaAberta === 'registrar' && <ListaMenu menu={registrar} />}
        {folhaAberta === 'mais' && (
          <>
            <ListaMenu menu={principal} />
            {podeTrocar && eu?.contexto && (
              <>
                <p className={estilos.grupo}>{eu.contexto.rotulo}</p>
                <button type="button" className={estilos.linha} onClick={() => setFolha('contexto')}>
                  <Icone nome="bi-arrow-left-right" />
                  <span>Trocar</span>
                </button>
              </>
            )}
            {eu && <Conta eu={eu} />}
          </>
        )}
        {folhaAberta === 'contexto' && eu?.contexto && <ListaContexto contexto={eu.contexto} />}
      </Folha>
    </div>
  );
}
