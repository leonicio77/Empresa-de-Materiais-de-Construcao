import { useEffect, useState, type KeyboardEvent } from 'react';
import { useController } from 'react-hook-form';
import type { FieldOption, FieldSchema } from '../../types/schema';
import { cx, fieldClassName, useFieldId } from './fieldProps';
import { useBuscarOpcoes } from './opcoes';
import { useRegistrarAtributos } from '../AtributosContext';

const ESPERA_BUSCA_MS = 300;

function valoresDe(valor: unknown): string[] {
  if (Array.isArray(valor)) return valor.map(String);
  if (valor === null || valor === undefined || valor === '' || valor === false) return [];
  return [String(valor)];
}

/**
 * Campo FK/M2M com lista grande demais para um select: busca no servidor
 * enquanto o usuário digita (combobox ARIA: setas, Enter, Esc). No modo
 * `multiplo`, os escolhidos aparecem como chips removíveis e o valor é uma
 * lista; senão, o valor é o id escolhido (texto).
 */
export function Autocomplete({ field, multiplo = false }: { field: FieldSchema; multiplo?: boolean }) {
  const id = useFieldId(field.name);
  const idLista = `${id}-opcoes`;
  const buscar = useBuscarOpcoes();
  const { field: controle, fieldState } = useController({ name: field.name });
  const valores = valoresDe(controle.value);
  const chaveValores = valores.join(',');

  const [opcoesCacheadas, setOpcoesCacheadas] = useState<Record<string, FieldOption>>({});
  const [texto, setTexto] = useState('');
  const [editando, setEditando] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [opcoes, setOpcoes] = useState<FieldOption[]>([]);
  const [ativo, setAtivo] = useState(-1);
  const [situacao, setSituacao] = useState<'buscando' | 'ok' | 'erro'>('buscando');

  function lembrar(lista: FieldOption[]) {
    setOpcoesCacheadas((atual) => ({ ...atual, ...Object.fromEntries(lista.map((o) => [String(o.value), o])) }));
  }

  // Rótulos dos valores já escolhidos (dados iniciais, modo Corrigir).
  useEffect(() => {
    const faltando = chaveValores ? chaveValores.split(',').filter((v) => !(v in opcoesCacheadas)) : [];
    if (faltando.length === 0) return;
    let vivo = true;
    buscar(field, { ids: faltando }).then((r) => { if (vivo) lembrar(r.opcoes); }, () => {});
    return () => { vivo = false; };
  }, [buscar, field, chaveValores]);

  // Busca com debounce enquanto a lista está aberta.
  useEffect(() => {
    if (!aberto) return;
    let vivo = true;
    setSituacao('buscando');
    const timer = window.setTimeout(() => {
      const busca = texto.trim();
      buscar(field, busca ? { busca } : {}).then(
        (r) => {
          if (!vivo) return;
          setOpcoes(r.opcoes);
          lembrar(r.opcoes);
          setAtivo(r.opcoes.length > 0 ? 0 : -1);
          setSituacao('ok');
        },
        () => { if (vivo) setSituacao('erro'); },
      );
    }, ESPERA_BUSCA_MS);
    return () => {
      vivo = false;
      window.clearTimeout(timer);
    };
  }, [aberto, texto, buscar, field]);

  function fechar() {
    setAberto(false);
    setEditando(false);
    setTexto('');
  }

  function escolher(opcao: FieldOption) {
    const valor = String(opcao.value);
    lembrar([opcao]);
    if (multiplo) {
      if (!valores.includes(valor)) controle.onChange([...valores, valor]);
      setTexto('');
    } else {
      controle.onChange(valor);
      fechar();
    }
  }

  function remover(valor: string) {
    controle.onChange(valores.filter((v) => v !== valor));
  }

  function aoTeclar(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') {
      evento.preventDefault();
      if (!aberto) {
        setAberto(true);
        return;
      }
      const passo = evento.key === 'ArrowDown' ? 1 : -1;
      setAtivo((atual) => (opcoes.length > 0 ? Math.min(Math.max(atual + passo, 0), opcoes.length - 1) : -1));
    } else if (evento.key === 'Enter') {
      const opcao = opcoes[ativo];
      if (aberto && opcao) {
        evento.preventDefault(); // não envia o formulário
        escolher(opcao);
      }
    } else if (evento.key === 'Escape' && aberto) {
      evento.preventDefault();
      fechar();
    }
  }

  // Condições com `via` só olham FK de valor único.
  const unico = multiplo ? undefined : valores[0];
  useRegistrarAtributos(field.name, unico, unico !== undefined ? opcoesCacheadas[unico]?.atributos : undefined);

  const rotuloEscolhido = !multiplo && valores[0] !== undefined ? (opcoesCacheadas[valores[0]]?.label ?? '') : '';
  const erroCampo = fieldState.error?.message;

  return (
    <div className={fieldClassName(field, 'pci-field-autocomplete')}>
      <label htmlFor={id}>{field.label}</label>
      {multiplo && valores.length > 0 && (
        <ul className="pci-chips">
          {valores.map((valor) => {
            const rotulo = opcoesCacheadas[valor]?.label ?? valor;
            return (
              <li key={valor} className="pci-chip">
                {rotulo}
                <button type="button" onClick={() => remover(valor)} aria-label={`Remover ${rotulo}`}>×</button>
              </li>
            );
          })}
        </ul>
      )}
      <input
        ref={controle.ref}
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-expanded={aberto}
        aria-controls={idLista}
        aria-autocomplete="list"
        aria-activedescendant={aberto && ativo >= 0 ? `${idLista}-${ativo}` : undefined}
        aria-invalid={erroCampo ? true : undefined}
        placeholder="Digite para buscar…"
        value={multiplo || editando ? texto : rotuloEscolhido}
        onFocus={() => { setEditando(true); setAberto(true); }}
        onChange={(evento) => { setTexto(evento.target.value); setEditando(true); setAberto(true); }}
        onKeyDown={aoTeclar}
        onBlur={() => { fechar(); controle.onBlur(); }}
      />
      {aberto && (
        <ul id={idLista} role="listbox" aria-label={field.label} className="pci-autocomplete-opcoes">
          {situacao !== 'ok' || opcoes.length === 0 ? (
            <li role="presentation" className="pci-autocomplete-vazio">
              {situacao === 'buscando' ? 'Buscando…' : situacao === 'erro' ? 'Erro ao carregar opções.' : 'Nenhuma opção encontrada.'}
            </li>
          ) : (
            opcoes.map((opcao, indice) => (
              <li
                key={opcao.value}
                id={`${idLista}-${indice}`}
                role="option"
                aria-selected={valores.includes(String(opcao.value))}
                className={cx('pci-autocomplete-opcao', indice === ativo && 'pci-autocomplete-ativa')}
                // Sem isto, o blur do campo fecharia a lista antes do clique.
                onMouseDown={(evento) => evento.preventDefault()}
                onClick={() => escolher(opcao)}
              >
                {opcao.label}
              </li>
            ))
          )}
        </ul>
      )}
      {erroCampo && <span role="alert" className="pci-field-error">{erroCampo}</span>}
    </div>
  );
}
