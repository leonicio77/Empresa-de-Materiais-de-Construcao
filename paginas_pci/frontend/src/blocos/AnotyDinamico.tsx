import { Anoty, type ConfigAnoty } from '@pci/anoty';
import { useMemo } from 'react';
import { donoAtual } from '../cache/dono';
import { usePaginas } from '../contexto';
import type { AnotyEmbutido } from '../tipos';

/**
 * Carregado sob demanda por Anoty.tsx: o ANÓTY só é baixado se a página
 * tiver o bloco. Fila e nomes ficam no IndexedDB do próprio anoty_pci,
 * separados por usuário com o mesmo dono dos outros dados da página.
 */
export default function AnotyDinamico({ anoty }: { anoty: AnotyEmbutido }) {
  const { api } = usePaginas();
  const cfg = useMemo<ConfigAnoty>(
    () => ({
      usuario: donoAtual(api.getAuthHeaders()),
      urls: anoty.urls,
      aplicacao: anoty.aplicacao,
      voz: anoty.voz,
      getAuthHeaders: api.getAuthHeaders,
    }),
    [api, anoty],
  );
  return <Anoty cfg={cfg} />;
}
