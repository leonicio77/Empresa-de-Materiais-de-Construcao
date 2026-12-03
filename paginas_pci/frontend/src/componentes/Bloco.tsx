import { Component, useState, type ComponentType, type ReactNode } from 'react';
import { enviarAcao } from '../api';
import { COMPONENTES_BLOCO } from '../blocos';
import { usePaginas } from '../contexto';
import type { Acao, Bloco as TipoBloco } from '../tipos';
import { useNotificar } from './Notificacoes';
import { Botao, Icone, LinkBotao, SpinnerPequeno, classes } from './ui';
import estilos from './Bloco.module.css';

function BotaoDatasource({ blocoId, acao }: { blocoId: number; acao: Acao }) {
  const { api, recarregarDados } = usePaginas();
  const notificar = useNotificar();
  const [enviando, setEnviando] = useState(false);

  async function executar() {
    setEnviando(true);
    try {
      await enviarAcao(api, blocoId, acao.datasource, {});
      notificar('sucesso', `${acao.rotulo}: ação executada com sucesso.`);
      recarregarDados();
    } catch (erro) {
      notificar('erro', `Erro ao executar ação: ${erro instanceof Error ? erro.message : erro}`);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Botao variante={acao.variante} className={acao.css_classes} onClick={executar} disabled={enviando}>
      {enviando ? <SpinnerPequeno /> : acao.icone && <Icone nome={acao.icone} />}
      {acao.rotulo}
    </Botao>
  );
}

function Acoes({ blocoId, acoes }: { blocoId: number; acoes: Acao[] }) {
  if (acoes.length === 0) return null;
  return (
    <div className={estilos.acoes}>
      {acoes.map((acao, i) =>
        acao.tipo_acao === 'datasource' ? (
          <BotaoDatasource key={i} blocoId={blocoId} acao={acao} />
        ) : (
          <LinkBotao
            key={i}
            href={acao.url}
            variante={acao.variante}
            className={acao.css_classes}
            {...(acao.tipo_acao === 'link_externo' ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          >
            {acao.icone && <Icone nome={acao.icone} />}
            {acao.rotulo}
          </LinkBotao>
        ),
      )}
    </div>
  );
}

/** Tipo recebido do backend sem componente correspondente (versões desalinhadas). */
function BlocoDesconhecido({ tipo }: { tipo: string }) {
  return <p className={estilos.desconhecido}>Tipo de bloco "{tipo}" não reconhecido.</p>;
}

/**
 * Erro ao renderizar um bloco fica nele: sem isto, o React desmonta a página
 * inteira e ela fica em branco (ex.: painel offline no celular).
 */
class ProtecaoBloco extends Component<{ blocoId: number; children: ReactNode }, { erro: boolean }> {
  state = { erro: false };

  static getDerivedStateFromError() {
    return { erro: true };
  }

  componentDidCatch(erro: unknown) {
    console.error(`paginas_pci: o bloco ${this.props.blocoId} quebrou ao ser exibido.`, erro);
  }

  render() {
    if (this.state.erro) {
      return <p className={estilos.desconhecido}>Não foi possível exibir este bloco. Recarregue a página.</p>;
    }
    return this.props.children;
  }
}

export function Bloco({ bloco }: { bloco: TipoBloco }) {
  // O cast é seguro: COMPONENTES_BLOCO é indexado pelo próprio discriminante.
  const Componente = COMPONENTES_BLOCO[bloco.tipo] as ComponentType<{ bloco: TipoBloco }> | undefined;
  const semMoldura = bloco.tipo === 'separador';

  return (
    <div
      // Classes/atributos estáveis mantidos para CSS e scripts das apps hospedeiras.
      className={classes('pci-bloco', `pci-bloco-${bloco.tipo}`, estilos.bloco, bloco.css_classes)}
      data-bloco-id={bloco.id}
      data-bloco-tipo={bloco.tipo}
    >
      <div className={semMoldura ? estilos.semMoldura : estilos.cartao}>
        {bloco.titulo && (
          <header className={estilos.cabecalho}>
            <h3>{bloco.titulo}</h3>
            {bloco.subtitulo && <p>{bloco.subtitulo}</p>}
          </header>
        )}
        <div className={estilos.corpo}>
          <ProtecaoBloco blocoId={bloco.id}>
            {Componente ? <Componente bloco={bloco} /> : <BlocoDesconhecido tipo={bloco.tipo} />}
          </ProtecaoBloco>
        </div>
        <Acoes blocoId={bloco.id} acoes={bloco.acoes} />
      </div>
    </div>
  );
}
