import { lazy, Suspense } from 'react';
import { Carregando, MensagemErro } from '../componentes/ui';
import type { BlocoDoTipo } from '../tipos';

const FormularioDinamico = lazy(() => import('./FormularioDinamico'));

/**
 * O bloco não tem implementação própria de formulário: renderiza o
 * formulário do formulario_pci (schema embutido no JSON da página) com o
 * DynamicForm de @pci/formulario-dinamico e envia para o submit dele.
 */
export function Formulario({ bloco }: { bloco: BlocoDoTipo<'formulario'> }) {
  const { formulario, botao_texto = 'Enviar', apos_salvar, id_preenche, erro } = bloco.config;

  if (erro || !formulario) return <MensagemErro texto={erro ?? 'Formulário não configurado.'} />;

  return (
    <Suspense fallback={<Carregando texto="Carregando formulário…" />}>
      <FormularioDinamico blocoId={bloco.id} formulario={formulario} botaoTexto={botao_texto} aposSalvar={apos_salvar} idPreenche={id_preenche} />
    </Suspense>
  );
}
