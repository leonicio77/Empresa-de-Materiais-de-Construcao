import { useCallback, useMemo, useState } from 'react';
import type { ColunaSchema } from '../types/schema';

const PREFIXO = 'pci_exibicao_colunas_';

function lerOcultas(chave: string): string[] {
  try {
    const bruto = localStorage.getItem(PREFIXO + chave);
    const lista: unknown = bruto ? JSON.parse(bruto) : [];
    return Array.isArray(lista) ? lista.filter((n): n is string => typeof n === 'string') : [];
  } catch {
    return []; // storage bloqueado ou JSON corrompido
  }
}

function gravarOcultas(chave: string, ocultas: string[]): void {
  try {
    localStorage.setItem(PREFIXO + chave, JSON.stringify(ocultas));
  } catch {
    // Storage bloqueado: a escolha vale só nesta visita.
  }
}

/**
 * Colunas que este usuário escolheu ver, lembradas no aparelho. Guarda as
 * OCULTAS: uma coluna nova no Admin aparece para todo mundo. Nunca deixa
 * esconder a última coluna visível.
 */
export function useColunasVisiveis(colunas: ColunaSchema[], chave: string): [ColunaSchema[], (nome: string) => void] {
  const [ocultas, setOcultas] = useState<string[]>(() => lerOcultas(chave));

  const visiveis = useMemo(() => {
    const filtradas = colunas.filter((c) => !ocultas.includes(c.name));
    return filtradas.length ? filtradas : colunas;
  }, [colunas, ocultas]);

  const alternar = useCallback(
    (nome: string) => {
      setOcultas((atuais) => {
        const esconder = !atuais.includes(nome);
        if (esconder && colunas.filter((c) => !atuais.includes(c.name)).length <= 1) return atuais;
        const novas = esconder ? [...atuais, nome] : atuais.filter((n) => n !== nome);
        gravarOcultas(chave, novas);
        return novas;
      });
    },
    [colunas, chave],
  );

  return [visiveis, alternar];
}
