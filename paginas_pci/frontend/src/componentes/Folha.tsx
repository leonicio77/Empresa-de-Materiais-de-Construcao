import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { navegacao } from './navegar';
import { Icone } from './ui';
import estilos from './Folha.module.css';

const SELETOR_FOCAVEL =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Link da folha que navega na mesma aba: a página nova substitui a entrada
 * que a folha empilhou no histórico; senão o voltar de lá exigiria dois toques.
 */
function aoClicarNoPainel(evento: MouseEvent<HTMLDivElement>) {
  evento.stopPropagation();
  if (evento.defaultPrevented || evento.button !== 0) return;
  if (evento.ctrlKey || evento.metaKey || evento.shiftKey || evento.altKey) return;
  if (!(evento.target instanceof Element)) return;
  const ancora = evento.target.closest<HTMLAnchorElement>('a[href]');
  if (!ancora || !evento.currentTarget.contains(ancora)) return;
  if (ancora.target === '_blank' || ancora.hasAttribute('download')) return;
  evento.preventDefault();
  navegacao.substituir(ancora.href);
}

interface PropsFolha {
  aberta: boolean;
  aoFechar: () => void;
  titulo: string;
  children: ReactNode;
}

/**
 * Painel que sobe do rodapé (no celular) ou entra pela direita (a partir
 * de 768px). Fecha com véu, Esc, botão e o voltar do Android: ao abrir,
 * empilha uma entrada no histórico; o voltar a consome e fecha a folha.
 * Enquanto aberta, prende o foco e trava a rolagem do fundo.
 */
export function Folha({ aberta, aoFechar, titulo, children }: PropsFolha) {
  const idTitulo = useId();
  const painel = useRef<HTMLDivElement>(null);
  const aoFecharRef = useRef(aoFechar);
  aoFecharRef.current = aoFechar;

  useEffect(() => {
    if (!aberta) return;
    const anterior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let fechadaPeloVoltar = false;
    history.pushState({ pciFolha: true }, '');
    const rolagemAnterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const aoVoltar = (evento: PopStateEvent) => {
      // Voltou para outra entrada de folha (StrictMode em dev): não é o voltar do usuário.
      if ((evento.state as { pciFolha?: boolean } | null)?.pciFolha) return;
      fechadaPeloVoltar = true;
      aoFecharRef.current();
    };

    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') {
        evento.preventDefault();
        aoFecharRef.current();
        return;
      }
      if (evento.key !== 'Tab' || !painel.current) return;
      const focaveis = [...painel.current.querySelectorAll<HTMLElement>(SELETOR_FOCAVEL)];
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (!primeiro || !ultimo) return;
      const ativo = document.activeElement;
      // Foco no próprio painel (recém-aberta) ou fora dele: posição inicial.
      const noInicio = ativo === painel.current || !painel.current.contains(ativo);
      if (evento.shiftKey && (noInicio || ativo === primeiro)) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && (noInicio || ativo === ultimo)) {
        evento.preventDefault();
        primeiro.focus();
      }
    };

    window.addEventListener('popstate', aoVoltar);
    document.addEventListener('keydown', aoTeclar);
    painel.current?.focus();

    return () => {
      window.removeEventListener('popstate', aoVoltar);
      document.removeEventListener('keydown', aoTeclar);
      document.body.style.overflow = rolagemAnterior;
      if (!fechadaPeloVoltar && (history.state as { pciFolha?: boolean } | null)?.pciFolha) history.back();
      anterior?.focus();
    };
  }, [aberta]);

  if (!aberta) return null;

  return createPortal(
    <div className={estilos.veu} onClick={aoFechar}>
      <div
        ref={painel}
        className={estilos.folha}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        tabIndex={-1}
        onClick={aoClicarNoPainel}
      >
        <div className={estilos.cabecalho}>
          <h2 id={idTitulo}>{titulo}</h2>
          <button type="button" className={estilos.fechar} onClick={aoFechar} aria-label="Fechar">
            <Icone nome="bi-x-lg" />
          </button>
        </div>
        <div className={estilos.conteudo}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}
