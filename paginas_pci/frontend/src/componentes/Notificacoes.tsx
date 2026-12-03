import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icone, estilosUi } from './ui';

type TipoNotificacao = 'sucesso' | 'aviso' | 'erro';

interface Notificacao {
  id: number;
  tipo: TipoNotificacao;
  texto: string;
}

type Notificar = (tipo: TipoNotificacao, texto: string) => void;

const Contexto = createContext<Notificar>(() => {});

const DURACAO_MS = 5000;

const APARENCIA: Record<TipoNotificacao, { classe: string; icone: string; cor: string }> = {
  sucesso: { classe: estilosUi.notificacao!, icone: 'bi-check-circle-fill', cor: 'var(--pci-verde)' },
  aviso: { classe: estilosUi.notificacaoAviso!, icone: 'bi-cloud-arrow-up-fill', cor: 'var(--pci-amarelo)' },
  erro: { classe: estilosUi.notificacaoErro!, icone: 'bi-x-circle-fill', cor: 'var(--pci-vermelho)' },
};

/** Substitui os alert() do renderer antigo por avisos não bloqueantes. */
export function ProvedorNotificacoes({ children }: { children: ReactNode }) {
  const [itens, setItens] = useState<Notificacao[]>([]);
  const proximoId = useRef(0);

  const remover = useCallback((id: number) => {
    setItens((atuais) => atuais.filter((n) => n.id !== id));
  }, []);

  const notificar = useCallback<Notificar>((tipo, texto) => {
    const id = ++proximoId.current;
    setItens((atuais) => [...atuais, { id, tipo, texto }]);
    window.setTimeout(() => remover(id), DURACAO_MS);
  }, [remover]);

  const valor = useMemo(() => notificar, [notificar]);

  return (
    <Contexto.Provider value={valor}>
      {children}
      <div className={estilosUi.notificacoes} aria-live="polite">
        {itens.map((n) => (
          <div
            key={n.id}
            className={APARENCIA[n.tipo].classe}
            role={n.tipo === 'erro' ? 'alert' : 'status'}
          >
            <Icone nome={APARENCIA[n.tipo].icone} style={{ color: APARENCIA[n.tipo].cor }} />
            <span>{n.texto}</span>
            <button type="button" className={estilosUi.fechar} onClick={() => remover(n.id)} aria-label="Fechar">
              <Icone nome="bi-x" />
            </button>
          </div>
        ))}
      </div>
    </Contexto.Provider>
  );
}

export function useNotificar(): Notificar {
  return useContext(Contexto);
}
