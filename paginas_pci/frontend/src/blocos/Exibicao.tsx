import { lazy, Suspense } from 'react';
import { Carregando, MensagemErro } from '../componentes/ui';
import type { BlocoDoTipo } from '../tipos';

const ExibicaoDinamica = lazy(() => import('./ExibicaoDinamica'));

/**
 * O bloco não tem tabela própria: renderiza a exibição do exibicao_pci
 * (schema embutido no JSON da página) com o ExibicaoDados de
 * @pci/exibicao-dados, que busca as linhas no endpoint dela.
 */
export function Exibicao({ bloco }: { bloco: BlocoDoTipo<'exibicao'> }) {
  const { exibicao, editar, erro } = bloco.config;

  if (erro || !exibicao) return <MensagemErro texto={erro ?? 'Exibição não configurada.'} />;

  return (
    <Suspense fallback={<Carregando texto="Carregando tabela…" />}>
      <ExibicaoDinamica blocoId={bloco.id} titulo={bloco.titulo} exibicao={exibicao} editar={editar} />
    </Suspense>
  );
}
