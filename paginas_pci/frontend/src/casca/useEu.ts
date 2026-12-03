import { useEffect, useState } from 'react';
import { usePaginas } from '../contexto';
import type { Eu } from '../tipos';

/** Prefixo "pci_eu_" está em PREFIXOS_DO_USUARIO (cache/dono.ts): some quando o usuário muda. */
export const CHAVE_EU = 'pci_eu_dados';
/** Quando a cópia foi salva (epoch ms): a casca só confia nela por `offline_dias`. */
export const CHAVE_EU_SALVO_EM = 'pci_eu_salvo_em';
const TIMEOUT_EU_MS = 8_000;

function salvar(eu: Eu | null): void {
  try {
    if (eu) {
      localStorage.setItem(CHAVE_EU, JSON.stringify(eu));
      localStorage.setItem(CHAVE_EU_SALVO_EM, String(Date.now()));
    } else {
      localStorage.removeItem(CHAVE_EU);
      localStorage.removeItem(CHAVE_EU_SALVO_EM);
    }
  } catch {
    // Storage bloqueado: segue sem cópia.
  }
}

function lerSalvoEm(): number {
  try {
    return Number(localStorage.getItem(CHAVE_EU_SALVO_EM) ?? 0) || 0;
  } catch {
    return 0;
  }
}

function pareceContexto(c: unknown): boolean {
  if (c === null) return true;
  if (typeof c !== 'object') return false;
  const { rotulo, opcoes } = c as { rotulo?: unknown; opcoes?: unknown };
  return typeof rotulo === 'string' && Array.isArray(opcoes);
}

function pareceEu(dados: unknown): dados is Eu {
  if (typeof dados !== 'object' || dados === null) return false;
  const d = dados as Record<string, unknown>;
  return (
    typeof d.nome === 'string' &&
    typeof d.superusuario === 'boolean' &&
    Array.isArray(d.permissoes) &&
    d.permissoes.every((p) => typeof p === 'string') &&
    typeof d.url_sair === 'string' &&
    pareceContexto(d.contexto)
  );
}

/** Cópia salva; antiga ou corrompida é descartada e apagada. */
function lerSalvo(): Eu | null {
  try {
    const texto = localStorage.getItem(CHAVE_EU);
    if (!texto) return null;
    const dados: unknown = JSON.parse(texto);
    if (pareceEu(dados)) return dados;
  } catch {
    // JSON inválido ou storage bloqueado: descarta.
  }
  salvar(null);
  return null;
}

/** Situação da consulta ao /eu/: esperando, o servidor respondeu, ou sem rede/erro. */
export type RedeEu = 'aguardando' | 'respondeu' | 'falhou';

export interface EstadoEu {
  eu: Eu | null;
  /** Quando a cópia em `eu` foi salva (0 = sem cópia). Resposta da rede: agora. */
  salvoEm: number;
  rede: RedeEu;
}

/**
 * Quem está usando (nome, permissões, contexto). Começa pela cópia salva no
 * aparelho, que serve offline, e troca pela resposta da rede quando chega.
 * `ativo = false` (página pública sem login): não chama a API.
 */
export function useEu(ativo: boolean): Eu | null {
  return useEstadoEu(ativo).eu;
}

/** Como useEu, mais a idade da cópia e a situação da rede (portão de permissão offline). */
export function useEstadoEu(ativo: boolean): EstadoEu {
  const { api } = usePaginas();
  const [estado, setEstado] = useState<EstadoEu>(() => {
    const eu = ativo ? lerSalvo() : null;
    return { eu, salvoEm: eu ? lerSalvoEm() : 0, rede: ativo ? 'aguardando' : 'falhou' };
  });
  const setEu = (eu: Eu | null) => setEstado({ eu, salvoEm: eu ? Date.now() : 0, rede: 'respondeu' });
  const falhou = () => setEstado((atual) => ({ ...atual, rede: 'falhou' }));

  useEffect(() => {
    if (!ativo) return;
    // Abortado pelo timeout = sem rede; pela desmontagem = não mexe no estado.
    let desmontado = false;
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), TIMEOUT_EU_MS);
    fetch(api.urls.eu, {
      headers: { Accept: 'application/json', ...api.getAuthHeaders() },
      credentials: 'same-origin',
      signal: controle.signal,
    })
      .then(async (resposta) => {
        if (desmontado) return;
        if (resposta.status === 401 || resposta.status === 403) {
          salvar(null);
          setEu(null);
          return;
        }
        if (!resposta.ok) {
          falhou();
          return;
        }
        const dados: unknown = await resposta.json();
        if (desmontado) return;
        if (!pareceEu(dados)) {
          falhou();
          return;
        }
        salvar(dados);
        setEu(dados);
      })
      .catch(() => {
        // Sem rede ou timeout: fica a cópia salva.
        if (!desmontado) falhou();
      })
      .finally(() => clearTimeout(timer));
    return () => {
      desmontado = true;
      clearTimeout(timer);
      controle.abort();
    };
  }, [ativo, api]);

  return estado;
}
