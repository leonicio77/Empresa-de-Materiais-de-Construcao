import { useCallback, useEffect, useState } from 'react';
import { ehErroDoServidor } from '../dados/consulta';
import type { ExibicaoSchema, FonteDados, ParametrosConsulta, RespostaDados } from '../types/schema';
import { useDebounce } from './useDebounce';

export type EstadoExibicao =
  | { status: 'carregando'; dados?: RespostaDados }
  /** `salvoEm` definido = dados do aparelho (epoch ms); `atualizando` = a rede ainda pode trazer dados novos. */
  | { status: 'ok'; dados: RespostaDados; salvoEm?: number; atualizando: boolean }
  | { status: 'erro'; mensagem: string };

/** Espera da digitação (busca e filtros) antes de consultar. */
export const ATRASO_DIGITACAO_MS = 350;
/** Com dados salvos na tela, depois disso sem resposta o aviso passa a "sem conexão". */
export const ESPERA_ATUALIZACAO_MS = 10_000;

function semVazios(filtros: Record<string, string>): Record<string, string> {
  const limpos: Record<string, string> = {};
  for (const [chave, valor] of Object.entries(filtros)) if (valor.trim()) limpos[chave] = valor.trim();
  return limpos;
}

export interface OpcoesExibicao {
  dadosUrl: string;
  schema: ExibicaoSchema;
  fonte: FonteDados;
  /** Mudou = recarrega (ex.: um formulário da página enviou dados). */
  versao: number;
}

/**
 * Estado da tabela: o que o usuário digitou (busca, filtros), a consulta
 * aplicada e os dados. Offline-first quando a fonte tem `lerSalvos`: o
 * que está no aparelho aparece na hora e a rede atualiza depois (ou, se o
 * servidor recusar, dá lugar ao erro). Busca,
 * filtros e ordenação novos voltam para a página 1. Enquanto recarrega,
 * os dados anteriores continuam na tela (sem piscar). Recarrega também
 * quando a conexão volta.
 */
export function useExibicao({ dadosUrl, schema, fonte, versao }: OpcoesExibicao) {
  const [busca, setBusca] = useState('');
  const [filtros, setFiltros] = useState<Record<string, string>>({});
  const [consulta, setConsulta] = useState<ParametrosConsulta>(() => ({
    pagina: 1,
    busca: '',
    ordenar: schema.ordenacao_padrao,
    filtros: {},
  }));
  const [estado, setEstado] = useState<EstadoExibicao>({ status: 'carregando' });
  const [tentativa, setTentativa] = useState(0);

  const buscaAplicada = useDebounce(busca.trim(), ATRASO_DIGITACAO_MS);
  const filtrosAplicados = useDebounce(JSON.stringify(semVazios(filtros)), ATRASO_DIGITACAO_MS);

  useEffect(() => {
    setConsulta((atual) =>
      atual.busca === buscaAplicada && JSON.stringify(atual.filtros) === filtrosAplicados
        ? atual
        : { ...atual, busca: buscaAplicada, filtros: JSON.parse(filtrosAplicados) as Record<string, string>, pagina: 1 },
    );
  }, [buscaAplicada, filtrosAplicados]);

  useEffect(() => {
    const aoFicarOnline = () => setTentativa((n) => n + 1);
    window.addEventListener('online', aoFicarOnline);
    return () => window.removeEventListener('online', aoFicarOnline);
  }, []);

  const chaveConsulta = JSON.stringify(consulta);

  useEffect(() => {
    const parametros = JSON.parse(chaveConsulta) as ParametrosConsulta;
    const controle = new AbortController();
    const salvos = fonte.lerSalvos?.(dadosUrl, parametros) ?? null;

    if (salvos) {
      setEstado({ status: 'ok', dados: salvos.dados, salvoEm: salvos.salvoEm, atualizando: true });
    } else {
      setEstado((anterior) => ({ status: 'carregando', dados: anterior.status === 'erro' ? undefined : anterior.dados }));
    }

    const aviso = salvos
      ? window.setTimeout(() => {
          setEstado((atual) => (atual.status === 'ok' && atual.atualizando ? { ...atual, atualizando: false } : atual));
        }, ESPERA_ATUALIZACAO_MS)
      : undefined;

    fonte
      .buscar(dadosUrl, parametros, controle.signal)
      .then((dados) => {
        if (!controle.signal.aborted) setEstado({ status: 'ok', dados, atualizando: false });
      })
      .catch((erro: unknown) => {
        if (controle.signal.aborted) return;
        // Só a falta de rede mantém os dados salvos. Se o servidor respondeu
        // (401/403 de outro usuário, filtro inválido…), eles saem da tela.
        setEstado(
          salvos && !ehErroDoServidor(erro)
            ? { status: 'ok', dados: salvos.dados, salvoEm: salvos.salvoEm, atualizando: false }
            : { status: 'erro', mensagem: erro instanceof Error ? erro.message : 'Falha ao carregar os dados.' },
        );
      })
      .finally(() => window.clearTimeout(aviso));

    return () => {
      controle.abort();
      window.clearTimeout(aviso);
    };
  }, [fonte, dadosUrl, chaveConsulta, versao, tentativa]);

  const definirFiltro = useCallback((chave: string, valor: string) => {
    setFiltros((atuais) => ({ ...atuais, [chave]: valor }));
  }, []);

  const limparFiltros = useCallback(() => setFiltros({}), []);

  /** Clique no cabeçalho: crescente; de novo, decrescente. */
  const alternarOrdenacao = useCallback((nome: string, atual: string) => {
    setConsulta((c) => ({ ...c, ordenar: atual === nome ? `-${nome}` : nome, pagina: 1 }));
  }, []);

  const irParaPagina = useCallback((pagina: number) => {
    setConsulta((c) => ({ ...c, pagina: Math.max(1, pagina) }));
  }, []);

  return { estado, consulta, busca, setBusca, filtros, definirFiltro, limparFiltros, alternarOrdenacao, irParaPagina };
}
