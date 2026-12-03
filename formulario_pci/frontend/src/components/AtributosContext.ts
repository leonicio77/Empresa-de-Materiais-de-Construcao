import { createContext, useContext, useEffect } from 'react';
import type { AtributosDaOpcao } from '../regras/regras';

/**
 * Registra os atributos da opção escolhida num campo FK (`produto` ou
 * `itens.0.produto`), usados pelas condições com `via`. `undefined` apaga.
 */
export type RegistrarAtributos = (campo: string, valor: string, atributos: AtributosDaOpcao | undefined) => void;

export const AtributosContext = createContext<RegistrarAtributos>(() => {});

/** Mantém registrados os atributos da opção `valor` enquanto ela estiver escolhida no campo. */
export function useRegistrarAtributos(campo: string, valor: string | undefined, atributos: AtributosDaOpcao | undefined) {
  const registrar = useContext(AtributosContext);
  useEffect(() => {
    if (!valor || !atributos) return;
    registrar(campo, valor, atributos);
    return () => registrar(campo, valor, undefined);
  }, [registrar, campo, valor, atributos]);
}
