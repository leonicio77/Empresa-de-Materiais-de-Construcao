import { useEffect, useState } from 'react';
import { buscarDadosBloco, ErroSemConexao, lerDadosSalvos, parametrosDaPagina } from '../api';
import { usePaginas } from '../contexto';

export type EstadoDados<T> =
  | { status: 'carregando'; dados?: T }
  /** `salvoEm` definido = dados do cache (epoch ms); `atualizando` = a rede ainda pode trazer dados novos. */
  | { status: 'ok'; dados: T; salvoEm?: number; atualizando: boolean }
  | { status: 'erro'; mensagem: string };

/** Com dados salvos na tela, depois disso sem resposta o aviso passa a "sem conexão". */
const ESPERA_ATUALIZACAO_MS = 10_000;

/**
 * Carrega os dados de um bloco dinâmico, offline-first: os dados salvos
 * aparecem na hora e a rede atualiza em segundo plano. Recarrega quando
 * `params` muda (paginação, busca), quando uma ação da página chama
 * recarregarDados() e quando a conexão volta. Sem dados salvos, mantém os
 * anteriores na tela enquanto carrega, para evitar piscar.
 */
export function useBlocoDados<T>(blocoId: number, params: Record<string, string> = {}): EstadoDados<T> {
  const { api, versaoDados } = usePaginas();
  const [estado, setEstado] = useState<EstadoDados<T>>({ status: 'carregando' });
  const [tentativa, setTentativa] = useState(0);
  // O ?id= da página vai junto (e entra na chave do cache).
  const chaveParams = new URLSearchParams({ ...params, ...parametrosDaPagina() }).toString();

  useEffect(() => {
    const aoFicarOnline = () => setTentativa((n) => n + 1);
    window.addEventListener('online', aoFicarOnline);
    return () => window.removeEventListener('online', aoFicarOnline);
  }, []);

  useEffect(() => {
    const controle = new AbortController();
    const parametros = new URLSearchParams(chaveParams);
    const salvos = lerDadosSalvos<T>(blocoId, parametros);

    if (salvos) {
      setEstado({ status: 'ok', dados: salvos.dados, salvoEm: salvos.salvoEm, atualizando: true });
    } else {
      setEstado((anterior) => ({
        status: 'carregando',
        dados: anterior.status === 'erro' ? undefined : anterior.dados,
      }));
    }

    // Com dados salvos na tela, a rede lenta vira "sem conexão" — mas a
    // requisição continua e, se chegar, atualiza.
    const aviso = salvos
      ? window.setTimeout(() => {
          setEstado((atual) => (atual.status === 'ok' && atual.atualizando ? { ...atual, atualizando: false } : atual));
        }, ESPERA_ATUALIZACAO_MS)
      : undefined;

    buscarDadosBloco<T>(api, blocoId, parametros, controle.signal)
      .then((dados) => setEstado({ status: 'ok', dados, atualizando: false }))
      .catch((erro: unknown) => {
        if (controle.signal.aborted) return;
        if (erro instanceof ErroSemConexao) {
          setEstado(salvos
            ? { status: 'ok', dados: salvos.dados, salvoEm: salvos.salvoEm, atualizando: false }
            : { status: 'erro', mensagem: 'Sem conexão e sem dados salvos para este bloco.' });
          return;
        }
        console.error(`paginas_pci: erro ao carregar bloco ${blocoId}:`, erro);
        setEstado({ status: 'erro', mensagem: erro instanceof Error ? erro.message : 'Falha ao carregar dados.' });
      })
      .finally(() => window.clearTimeout(aviso));

    return () => {
      controle.abort();
      window.clearTimeout(aviso);
    };
  }, [api, blocoId, chaveParams, versaoDados, tentativa]);

  return estado;
}
