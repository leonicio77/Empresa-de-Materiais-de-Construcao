import { useEffect, useState } from 'react';
import { useWatch } from 'react-hook-form';
import type { FieldOption, FieldSchema } from '../../types/schema';
import { fieldClassName, useFieldId } from './fieldProps';
import { useBuscarOpcoes } from './opcoes';

const TIPOS_NUMERICOS = new Set(['number', 'preco', 'peso']);

function valorVazio(valor: unknown): boolean {
  return valor === null || valor === undefined || valor === '' || (Array.isArray(valor) && valor.length === 0);
}

function idsDe(field: FieldSchema, valor: unknown): string[] {
  if (valorVazio(valor)) return [];
  if (field.type === 'multi') {
    return (Array.isArray(valor) ? valor : [valor]).map(String);
  }
  return [String(valor)];
}

function rotulosDeOpcoes(ids: string[], opcoes: FieldOption[] | null | undefined): string[] {
  const lista = opcoes ?? [];
  return ids.map((id) => lista.find((o) => String(o.value) === id)?.label ?? id);
}

/** Formata o valor de um campo somente leitura para exibição em texto. */
export function textoSomenteLeitura(field: FieldSchema, valor: unknown, rotulosFk?: string[]): string {
  if (valorVazio(valor)) return '—';
  if (field.type === 'checkbox') return valor ? 'Sim' : 'Não';

  if (field.type === 'picker' || field.type === 'multi') {
    if (field.fk) {
      return rotulosFk === undefined ? '…' : rotulosFk.join(', ');
    }
    return rotulosDeOpcoes(idsDe(field, valor), field.options).join(', ');
  }

  if (TIPOS_NUMERICOS.has(field.type) || typeof valor === 'number') {
    const numero = Number(valor);
    if (!Number.isFinite(numero)) return String(valor);
    if (field.type === 'preco') {
      return numero.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }
    return numero.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  }

  if (field.type === 'data') {
    const texto = String(valor);
    const data = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
    return data ? `${data[3]}/${data[2]}/${data[1]}` : texto;
  }

  return String(valor);
}

type EstadoRotulosFk =
  | { chave: string; status: 'carregando' }
  | { chave: string; status: 'ok'; opcoes: FieldOption[] }
  | { chave: string; status: 'erro' };

/** Campo só leitura: exibe o rótulo e o valor formatado em `<output>`, sem controle de entrada. */
export function SomenteLeitura({ field }: { field: FieldSchema }) {
  const id = useFieldId(field.name);
  const valor: unknown = useWatch({ name: field.name });
  const buscar = useBuscarOpcoes();

  const temFk = (field.type === 'picker' || field.type === 'multi') && Boolean(field.fk);
  const ids = temFk ? idsDe(field, valor) : [];
  const chave = ids.join('\0');

  const [estadoFk, setEstadoFk] = useState<EstadoRotulosFk>({ chave: '', status: 'carregando' });

  useEffect(() => {
    if (!temFk || !chave) return;
    const idsBusca = chave.split('\0');
    let vivo = true;
    setEstadoFk({ chave, status: 'carregando' });
    buscar(field, { ids: idsBusca }).then(
      (resposta) => {
        if (vivo) setEstadoFk({ chave, status: 'ok', opcoes: resposta.opcoes });
      },
      () => {
        if (vivo) setEstadoFk({ chave, status: 'erro' });
      },
    );
    return () => {
      vivo = false;
    };
  }, [buscar, field, temFk, chave]);

  let rotulosFk: string[] | undefined;
  if (temFk && ids.length > 0 && estadoFk.chave === chave) {
    if (estadoFk.status === 'ok') {
      rotulosFk = rotulosDeOpcoes(ids, estadoFk.opcoes);
    } else if (estadoFk.status === 'erro') {
      rotulosFk = ids;
    }
  }

  const texto = textoSomenteLeitura(field, valor, rotulosFk);

  return (
    <div className={fieldClassName(field, 'pci-field-somente-leitura')}>
      <span className="pci-field-label" id={`${id}-rotulo`}>{field.label}</span>
      <output id={id} aria-labelledby={`${id}-rotulo`}>{texto}</output>
    </div>
  );
}
