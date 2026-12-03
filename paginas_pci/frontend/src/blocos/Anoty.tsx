import { lazy, Suspense } from 'react';
import { Carregando, MensagemErro } from '../componentes/ui';
import type { BlocoDoTipo } from '../tipos';

const AnotyDinamico = lazy(() => import('./AnotyDinamico'));

/**
 * O bloco não tem tela própria: renderiza o ANÓTY do anoty_pci (registro
 * rápido por texto) com as URLs da API embutidas no JSON da página.
 */
export function Anoty({ bloco }: { bloco: BlocoDoTipo<'anoty'> }) {
  const { anoty, erro } = bloco.config;

  if (erro || !anoty) return <MensagemErro texto={erro ?? 'ANÓTY não configurado.'} />;

  return (
    <Suspense fallback={<Carregando texto="Carregando ANÓTY…" />}>
      <AnotyDinamico anoty={anoty} />
    </Suspense>
  );
}
