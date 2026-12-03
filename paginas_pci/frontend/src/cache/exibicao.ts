import {
  comQuery,
  consultarLocal,
  paramsParaQuery,
  type CopiaOffline,
  type ExibicaoSchema,
  type FonteDados,
  type ParametrosConsulta,
  type RespostaDados,
} from '@pci/exibicao-dados';
import { buscarJsonComCache, ErroApi, ErroSemConexao, lerCache, type ConfigApi } from '../api';

/**
 * Dados do bloco "exibicao" com cache offline (localStorage), injetados
 * no ExibicaoDados — como o cache/opcoes.ts faz para o DynamicForm. Cada
 * consulta (página, busca, filtros, ordenação) é guardada à parte: o que
 * já foi visto aparece na hora, offline também, e a rede atualiza depois.
 *
 * Cópia offline: ao preparar o aparelho, a casca baixa a exibição inteira
 * (?tudo=1, até o limite dela) e guarda à parte. Consulta que nunca foi
 * vista (outra página, busca, filtro) sai dessa cópia, calculada no aparelho.
 */

const PREFIXO = 'pci_exibicao_';

export const SEM_CONEXAO_SEM_DADOS = 'Sem conexão e sem dados salvos para esta consulta.';

export function chaveExibicao(url: string, params: ParametrosConsulta): string {
  return `${PREFIXO}${url}?${paramsParaQuery(params).toString()}`;
}

export function chaveCopiaOffline(url: string): string {
  return `${PREFIXO}tudo_${url}`;
}

/** Baixa e guarda a cópia offline da exibição (ver exibicao_pci.consulta.consultar_para_offline). */
export async function guardarCopiaOffline(api: ConfigApi, url: string, signal?: AbortSignal): Promise<CopiaOffline> {
  return buscarJsonComCache<CopiaOffline>(api, comQuery(url, new URLSearchParams({ tudo: '1' })), chaveCopiaOffline(url), signal);
}

function apagar(chave: string): void {
  try {
    localStorage.removeItem(chave);
  } catch {
    // Storage bloqueado: nada salvo.
  }
}

/**
 * @param aoReceber chamado com cada resposta que veio da rede (ex.: pré-carga dos registros das linhas).
 * @param schema com ele, consulta sem dados guardados sai da cópia offline.
 */
export function criarFonteDados(
  api: ConfigApi,
  aoReceber?: (resposta: RespostaDados) => void,
  schema?: ExibicaoSchema,
): FonteDados {
  return {
    async buscar(url, params, signal) {
      try {
        const resposta = await buscarJsonComCache<RespostaDados>(
          api,
          comQuery(url, paramsParaQuery(params)),
          chaveExibicao(url, params),
          signal,
        );
        aoReceber?.(resposta);
        return resposta;
      } catch (erro) {
        // Com dados salvos, o ExibicaoDados mantém os salvos e ignora a mensagem.
        if (erro instanceof ErroSemConexao) throw new Error(SEM_CONEXAO_SEM_DADOS);
        // Sem acesso: o que estava salvo não pode mais aparecer. (ErroApi tem
        // `status`, então o ExibicaoDados mostra o erro em vez dos salvos.)
        if (erro instanceof ErroApi && (erro.status === 401 || erro.status === 403)) {
          apagar(chaveExibicao(url, params));
          apagar(chaveCopiaOffline(url));
        }
        throw erro;
      }
    },
    lerSalvos(url, params) {
      const exata = lerCache<RespostaDados>(chaveExibicao(url, params));
      const copia = schema ? lerCache<CopiaOffline>(chaveCopiaOffline(url)) : null;
      // A mais recente: a consulta exata vista antes, ou a cópia baixada depois.
      if (!copia || (exata && exata.salvoEm >= copia.salvoEm)) return exata;
      return { dados: consultarLocal(copia.dados, schema!, params), salvoEm: copia.salvoEm };
    },
    // O CSV com a mesma autenticação dos dados (Bearer, se houver), não só o cookie.
    exportar(url) {
      return fetch(url, { headers: { Accept: 'text/csv', ...api.getAuthHeaders() }, credentials: 'same-origin' });
    },
  };
}
