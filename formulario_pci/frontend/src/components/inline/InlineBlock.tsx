import { useContext, useMemo } from 'react';
import { get, useFieldArray, useFormContext } from 'react-hook-form';
import type { FieldSchema, NestedSchema } from '../../types/schema';
import { Campo } from '../Campo';
import { RemocoesContext } from './remocoes';

const NUMERICOS = new Set(['number', 'preco', 'peso']);

export function linhaVazia(fields: FieldSchema[]): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((f) => [f.name, f.type === 'checkbox' ? false : f.type === 'multi' ? [] : NUMERICOS.has(f.type) ? undefined : '']),
  );
}

/** Linhas repetíveis de um inline (ex.: itens de um pedido), um cartão por linha. */
export function InlineBlock({ bloco }: { bloco: NestedSchema }) {
  const {
    control,
    getValues,
    formState: { errors },
  } = useFormContext();
  const { fields, append, remove } = useFieldArray({ control, name: bloco.name });
  const registrarRemocao = useContext(RemocoesContext);
  const erroBloco = (get(errors, `${bloco.name}.root`) ?? get(errors, bloco.name))?.message as string | undefined;
  const podeAdicionar = bloco.max === null || fields.length < bloco.max;
  const podeRemover = fields.length > bloco.min;

  function removerLinha(indice: number) {
    const id = getValues(`${bloco.name}.${indice}.id`);
    if (id !== undefined && id !== null && id !== '') registrarRemocao(bloco.name, id);
    remove(indice);
  }

  return (
    <fieldset className={bloco.fixas ? 'pci-inline pci-inline-fixo' : 'pci-inline'}>
      <legend>{bloco.label}</legend>
      {erroBloco && <span role="alert" className="pci-field-error">{erroBloco}</span>}
      {fields.map((linha, indice) => (
        <div key={linha.id} className="pci-inline-linha" role="group" aria-label={`${bloco.label} ${indice + 1}`}>
          <CamposDaLinha bloco={bloco} indice={indice} />
          {!bloco.fixas && (
            <button
              type="button"
              className="pci-inline-remover"
              disabled={!podeRemover}
              aria-label={`Remover ${bloco.label} ${indice + 1}`}
              onClick={() => removerLinha(indice)}
            >
              Remover
            </button>
          )}
        </div>
      ))}
      {!bloco.fixas && (
        <button
          type="button"
          className="pci-inline-adicionar"
          disabled={!podeAdicionar}
          aria-label={`Adicionar em ${bloco.label}`}
          onClick={() => append(linhaVazia(bloco.fields))}
        >
          + Adicionar
        </button>
      )}
    </fieldset>
  );
}

/** Os campos da linha com o nome completo (`itens.0.produto`); memo para não refazer a busca de opções. */
function CamposDaLinha({ bloco, indice }: { bloco: NestedSchema; indice: number }) {
  const campos = useMemo(
    () => bloco.fields.map((f) => ({ ...f, name: `${bloco.name}.${indice}.${f.name}` })),
    [bloco, indice],
  );
  return (
    <>
      {campos.map((field) => <Campo key={field.name} field={field} />)}
    </>
  );
}
