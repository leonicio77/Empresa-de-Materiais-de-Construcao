import { useEffect, useState } from 'react';
import { obter } from '../fila/fila';
import { lerChaveCorrecao } from '../hooks/useCorrecao';
import type { Secao } from '../tipos';
import { MensagemErro } from './ui';

function urlsDeFormulario(secoes: Secao[]): Set<string> {
  return new Set(
    secoes.flatMap((s) => s.blocos).flatMap((b) =>
      b.tipo === 'formulario' && b.config.formulario ? [b.config.formulario.submit_url] : [],
    ),
  );
}

/** Explica por que o `?corrigir=<chave>` não abriu nenhum formulário. */
export function AvisoCorrecao({ secoes }: { secoes: Secao[] }) {
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const chave = lerChaveCorrecao();
    if (!chave) return;
    let ativo = true;
    obter(chave).then(
      (item) => {
        if (!ativo) return;
        if (!item) {
          setAviso('Este envio pendente não existe mais: ele já foi enviado ou foi descartado.');
        } else if (!urlsDeFormulario(secoes).has(item.url)) {
          setAviso('O formulário deste envio pendente não está mais nesta página. Os dados continuam salvos em "Envios pendentes".');
        }
      },
      () => {},
    );
    return () => { ativo = false; };
  }, [secoes]);

  return aviso ? <MensagemErro texto={aviso} /> : null;
}
