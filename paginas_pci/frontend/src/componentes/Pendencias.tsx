import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { usePaginas } from '../contexto';
import { esvaziar } from '../fila/esvaziar';
import { descartar, listarDoDono, observar } from '../fila/fila';
import { ESTADOS_COM_PROBLEMA, ESTADOS_REENVIAVEIS, type EstadoItem, type ItemFila } from '../fila/tipos';
import { urlCorrecao } from '../hooks/useCorrecao';
import { useResumoFila } from '../hooks/useFila';
import { Botao, Carregando, Icone, LinkBotao, SpinnerPequeno, Vazio, classes, estilosUi } from './ui';
import estilos from './Pendencias.module.css';

const ROTULOS: Record<EstadoItem, string> = {
  pendente: 'Aguardando conexão',
  enviando: 'Enviando…',
  erro_validacao: 'Dados com erro',
  erro: 'Não pôde ser enviado',
  requer_login: 'Aguardando login',
};

/** Botão da casca com o número de envios da fila offline; some quando a fila está vazia. */
export function Pendencias() {
  const { total, comProblema } = useResumoFila();
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);

  if (total === 0 && !aberto) return null;

  return (
    <>
      <button
        ref={botao}
        type="button"
        className={classes(estilos.botao, comProblema > 0 && estilos.comProblema)}
        data-problema={comProblema > 0}
        onClick={() => setAberto(true)}
        aria-haspopup="dialog"
        aria-label={`Envios pendentes: ${total}`}
      >
        <Icone nome="bi-cloud-upload" />
        <span className={estilos.contador} aria-hidden="true">{total}</span>
      </button>
      {aberto && (
        <PainelPendencias
          aoFechar={() => {
            setAberto(false);
            // Depois do re-render: o botão pode ter sumido se a fila esvaziou.
            window.setTimeout(() => botao.current?.focus());
          }}
        />
      )}
    </>
  );
}

function PainelPendencias({ aoFechar }: { aoFechar: () => void }) {
  const { api } = usePaginas();
  const [itens, setItens] = useState<ItemFila[] | null>(null);
  const [deOutros, setDeOutros] = useState(0);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const painel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let ativo = true;
    const carregar = () => {
      listarDoDono().then(
        (r) => { if (ativo) { setItens(r.itens); setDeOutros(r.deOutros); } },
        () => { if (ativo) setItens([]); },
      );
    };
    carregar();
    const parar = observar(carregar);
    return () => {
      ativo = false;
      parar();
    };
  }, []);

  useEffect(() => {
    painel.current?.querySelector<HTMLElement>('button, a[href]')?.focus();
  }, []);

  /** Esc fecha; Tab fica preso dentro do painel. */
  function aoTeclar(evento: KeyboardEvent<HTMLDivElement>) {
    if (evento.key === 'Escape') {
      evento.stopPropagation();
      aoFechar();
      return;
    }
    if (evento.key !== 'Tab' || !painel.current) return;
    const focaveis = Array.from(painel.current.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]'));
    const primeiro = focaveis[0];
    const ultimo = focaveis.at(-1);
    if (evento.shiftKey && document.activeElement === primeiro) {
      evento.preventDefault();
      ultimo?.focus();
    } else if (!evento.shiftKey && document.activeElement === ultimo) {
      evento.preventDefault();
      primeiro?.focus();
    }
  }

  async function tentarAgora() {
    setEnviando(true);
    try {
      await esvaziar({ headers: api.getAuthHeaders(), ignorarEspera: true });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className={estilos.fundo} onClick={aoFechar}>
      <div
        ref={painel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pci-pendencias-titulo"
        className={estilos.painel}
        onClick={(evento) => evento.stopPropagation()}
        onKeyDown={aoTeclar}
      >
        <header className={estilos.cabecalho}>
          <h2 id="pci-pendencias-titulo">Envios pendentes</h2>
          <button type="button" className={estilosUi.fechar} onClick={aoFechar} aria-label="Fechar">
            <Icone nome="bi-x-lg" />
          </button>
        </header>

        {itens === null ? (
          <Carregando />
        ) : itens.length === 0 ? (
          <Vazio texto="Nenhum envio pendente." />
        ) : (
          <ul className={estilos.lista}>
            {itens.map((item) => (
              <li key={item.chave} className={estilos.item}>
                <div className={estilos.info}>
                  <strong>{item.metodo === 'PUT' ? `Edição: ${item.formulario.nome}` : item.formulario.nome}</strong>
                  <span className={estilos.detalhe}>
                    {item.pagina.titulo} · {new Date(item.criadoEm).toLocaleString('pt-BR')}
                  </span>
                  <span className={classes(estilos.estado, ESTADOS_COM_PROBLEMA.has(item.estado) && estilos.estadoProblema)}>
                    {ROTULOS[item.estado]}
                    {ESTADOS_COM_PROBLEMA.has(item.estado) && item.mensagem && ` — ${item.mensagem}`}
                  </span>
                </div>
                <div className={estilos.acoes}>
                  {confirmando === item.chave ? (
                    <>
                      <span className={estilos.confirmacao}>Descartar? Os dados serão perdidos.</span>
                      <Botao
                        variante="perigo"
                        onClick={() => { setConfirmando(null); void descartar(item.chave); }}
                      >
                        Sim, descartar
                      </Botao>
                      <Botao variante="secundario" onClick={() => setConfirmando(null)}>Não</Botao>
                    </>
                  ) : (
                    <>
                      {item.estado === 'erro_validacao' && (
                        <LinkBotao variante="primario" href={urlCorrecao(item)}>Corrigir</LinkBotao>
                      )}
                      <Botao variante="secundario" onClick={() => setConfirmando(item.chave)}>Descartar</Botao>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {deOutros > 0 && (
          <p className={estilos.deOutros} role="note">
            <Icone nome="bi-person-lock" />
            {deOutros === 1
              ? '1 envio de outro usuário deste aparelho aguardando ele entrar.'
              : `${deOutros} envios de outros usuários deste aparelho aguardando eles entrarem.`}
          </p>
        )}

        {itens?.some((i) => ESTADOS_REENVIAVEIS.has(i.estado)) && (
          <Botao variante="primario" className={estilos.tentar} onClick={tentarAgora} disabled={enviando}>
            {enviando ? <SpinnerPequeno /> : <Icone nome="bi-arrow-repeat" />}
            Tentar agora
          </Botao>
        )}
      </div>
    </div>
  );
}
