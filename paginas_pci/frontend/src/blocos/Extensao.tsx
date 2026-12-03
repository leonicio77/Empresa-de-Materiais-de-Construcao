import { useEffect, useRef } from 'react';
import { useNotificar } from '../componentes/Notificacoes';
import { MensagemErro } from '../componentes/ui';
import { usePaginas } from '../contexto';
import { hospedeira, type ContextoExtensao } from '../hospedeira';
import type { BlocoDoTipo } from '../tipos';

export const SEM_EXTENSAO = 'Bloco indisponível neste serviço.';

/** Abre um endereço (separado para os testes trocarem). */
export const navegacaoExtensao = { ir: (url: string) => window.location.assign(url) };

/**
 * Bloco desenhado pela app hospedeira: a casca dá o contêiner e chama
 * `window.PaginasPCI.blocos[nome](elemento, contexto)`. A função pode
 * devolver a limpeza, chamada quando o bloco sai da tela.
 */
export function Extensao({ bloco }: { bloco: BlocoDoTipo<'extensao'> }) {
  const { api } = usePaginas();
  const notificar = useNotificar();
  const ref = useRef<HTMLDivElement>(null);
  // Por ref: trocar de identidade a cada render não pode redesenhar a extensão (câmera, QR...).
  const notificarRef = useRef(notificar);
  notificarRef.current = notificar;
  const nome = bloco.config.nome ?? '';
  const desenhar = nome ? hospedeira().blocos?.[nome] : undefined;
  const opcoes = bloco.config.opcoes;

  useEffect(() => {
    const elemento = ref.current;
    if (!elemento || !desenhar) return;
    const contexto: ContextoExtensao = {
      id: new URLSearchParams(window.location.search).get('id'),
      opcoes: opcoes ?? {},
      notificar: (tipo, texto) => notificarRef.current(tipo, texto),
      getAuthHeaders: () => api.getAuthHeaders(),
      irPara: (url) => navegacaoExtensao.ir(url),
    };
    let limpar: void | (() => void);
    try {
      limpar = desenhar(elemento, contexto);
    } catch (erro) {
      console.error(`paginas_pci: erro na extensão "${nome}"`, erro);
      elemento.textContent = 'Não foi possível mostrar este bloco.';
    }
    return () => {
      try {
        if (typeof limpar === 'function') limpar();
      } catch (erro) {
        console.error(`paginas_pci: erro ao limpar a extensão "${nome}"`, erro);
      }
      elemento.replaceChildren();
    };
  }, [desenhar, nome, opcoes, api]);

  if (!desenhar) return <MensagemErro texto={SEM_EXTENSAO} />;
  return <div ref={ref} className="pci-x" data-extensao={nome} />;
}
