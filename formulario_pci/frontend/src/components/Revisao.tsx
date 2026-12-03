import { Fragment, useEffect, useState, type ReactNode } from 'react';
import type { FieldSchema } from '../types/schema';
import { etapaVisivel, type Etapa } from './etapas';
import { cx } from './fields/fieldProps';
import { useBuscarOpcoes } from './fields/opcoes';

export interface RevisaoProps {
  etapas: Etapa[];
  valores: Record<string, unknown>;
  /** Campos escondidos (caminhos completos nas linhas): não aparecem. */
  escondidos?: Set<string>;
  enviando: boolean;
  onEditar: (etapa: number) => void;
  onConfirmar: () => void;
  confirmarLabel: ReactNode;
  confirmarClassName?: string;
  className?: string;
}

const VAZIO = '—';
const NENHUM = new Set<string>();

function vazio(valor: unknown): boolean {
  return valor === null || valor === undefined || valor === '' || (Array.isArray(valor) && valor.length === 0);
}

function paraIds(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.map(String);
  return vazio(valor) || valor === false ? [] : [String(valor)];
}

/** Valor legível de um campo sem busca na rede. */
export function formatarValor(field: FieldSchema, valor: unknown): string {
  if (field.type === 'checkbox') return valor ? 'Sim' : 'Não';
  if (vazio(valor)) return VAZIO;
  if (field.type === 'data' && typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const [ano, mes, dia] = valor.split('-');
    return `${dia}/${mes}/${ano}`;
  }
  if (field.options) {
    const rotulos = new Map(field.options.map((o) => [String(o.value), o.label]));
    return paraIds(valor).map((id) => rotulos.get(id) ?? id).join(', ');
  }
  if (typeof File !== 'undefined' && valor instanceof File) return valor.name;
  if ((field.type === 'preco' || field.type === 'peso') && typeof valor === 'number') {
    return valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return Array.isArray(valor) ? valor.join(', ') : String(valor);
}

/** FK/M2M: rótulos pela mesma busca de opções do formulário (no paginas_pci, com cache offline). */
function RotuloRelacional({ field, valor }: { field: FieldSchema; valor: unknown }) {
  const buscar = useBuscarOpcoes();
  const ids = paraIds(valor);
  const chave = ids.join(',');
  const [rotulo, setRotulo] = useState(chave || VAZIO);

  useEffect(() => {
    if (!chave) return setRotulo(VAZIO);
    let vivo = true;
    const lista = chave.split(',');
    setRotulo(chave);
    buscar(field, { ids: lista }).then(
      (resposta) => {
        if (!vivo) return;
        const rotulos = new Map(resposta.opcoes.map((o) => [String(o.value), o.label]));
        setRotulo(lista.map((id) => rotulos.get(id) ?? id).join(', '));
      },
      () => {},
    );
    return () => { vivo = false; };
  }, [buscar, field, chave]);

  return <>{rotulo}</>;
}

function Valor({ field, valor }: { field: FieldSchema; valor: unknown }) {
  return field.fk ? <RotuloRelacional field={field} valor={valor} /> : <>{formatarValor(field, valor)}</>;
}

/** Última tela antes do envio: tudo o que foi preenchido, por etapa. */
export function Revisao({ etapas, valores, escondidos = NENHUM, enviando, onEditar, onConfirmar, confirmarLabel, confirmarClassName, className }: RevisaoProps) {
  return (
    <div className={cx('pci-revisao', className)}>
      <p className="pci-revisao-aviso">Confira os dados antes de enviar.</p>
      {etapas.map((etapa, indice) => {
        if (!etapaVisivel(etapa, escondidos)) return null;
        const titulo = etapa.titulo || 'Dados';
        const campos = etapa.fields.filter((f) => !escondidos.has(f.name));
        return (
          <section key={indice} className="pci-revisao-etapa" aria-label={titulo}>
            <h3>{titulo}</h3>
            {campos.length > 0 && (
              <dl>
                {campos.map((field) => (
                  <Fragment key={field.name}>
                    <dt>{field.label}</dt>
                    <dd><Valor field={field} valor={valores[field.name]} /></dd>
                  </Fragment>
                ))}
              </dl>
            )}
            {etapa.nested.map((bloco) => {
              const linhas = (valores[bloco.name] as Record<string, unknown>[] | undefined) ?? [];
              return (
                <div key={bloco.name} className="pci-revisao-inline">
                  <h4>{bloco.label}</h4>
                  {linhas.length === 0 ? (
                    <p>{VAZIO}</p>
                  ) : (
                    <ol>
                      {linhas.map((linha, i) => (
                        <li key={i}>
                          {bloco.fields.filter((f) => !escondidos.has(`${bloco.name}.${i}.${f.name}`)).map((field, j) => (
                            <Fragment key={field.name}>
                              {j > 0 && ' · '}
                              {field.label}: <span><Valor field={field} valor={linha[field.name]} /></span>
                            </Fragment>
                          ))}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              );
            })}
            <button type="button" className="pci-revisao-editar" aria-label={`Editar ${titulo}`} onClick={() => onEditar(indice)}>
              Editar
            </button>
          </section>
        );
      })}
      <button type="button" className={confirmarClassName} disabled={enviando} onClick={onConfirmar}>
        {confirmarLabel}
      </button>
    </div>
  );
}
