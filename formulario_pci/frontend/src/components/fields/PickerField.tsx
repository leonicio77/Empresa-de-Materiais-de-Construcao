import { useFormContext, useWatch } from 'react-hook-form';
import type { FieldComponentProps } from '../../registry/fieldRegistry';
import type { FieldOption, FieldSchema } from '../../types/schema';
import { Autocomplete } from './Autocomplete';
import { fieldClassName, useFieldId, useFieldError } from './fieldProps';
import { useOpcoesIniciais } from './opcoes';
import { useRegistrarAtributos } from '../AtributosContext';
import { LeituraQR, temLeituraQR } from './LeituraQR';

/**
 * Seleção única. Opções fixas (`choices`) → select. FK: a primeira página
 * decide — lista completa → select; lista grande → autocomplete.
 */
export function PickerField({ field }: FieldComponentProps) {
  if (!field.fk) return <SelectOpcoes field={field} opcoes={field.options ?? []} />;
  return <PickerRelacional field={field} />;
}

function PickerRelacional({ field }: { field: FieldSchema }) {
  const estado = useOpcoesIniciais(field);
  if (estado.status === 'ok') {
    const campo = estado.completo ? <SelectOpcoes field={field} opcoes={estado.opcoes} /> : <Autocomplete field={field} />;
    if (!temLeituraQR(field)) return campo;
    return (
      <div className="pci-picker-com-qr">
        {campo}
        <LeituraQR field={field} />
      </div>
    );
  }
  return <SelectIndisponivel field={field} erro={estado.status === 'erro'} />;
}

function SelectOpcoes({ field, opcoes }: { field: FieldSchema; opcoes: FieldOption[] }) {
  const id = useFieldId(field.name);
  const {
    register,
  } = useFormContext();
  const error = useFieldError(field.name);
  const valor = useWatch({ name: field.name });
  const escolhida = opcoes.find((o) => String(o.value) === String(valor ?? ''));
  useRegistrarAtributos(field.name, escolhida && String(escolhida.value), escolhida?.atributos);

  return (
    <div className={fieldClassName(field)}>
      <label htmlFor={id}>{field.label}</label>
      <select id={id} {...register(field.name)}>
        <option value="">Selecione…</option>
        {opcoes.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error && <span role="alert" className="pci-field-error">{error}</span>}
    </div>
  );
}

/**
 * Enquanto carrega (ou se falhou) o select não é registrado: montado só com
 * as opções, ele recebe o valor inicial do formulário já com a opção certa.
 */
function SelectIndisponivel({ field, erro }: { field: FieldSchema; erro: boolean }) {
  const id = useFieldId(field.name);
  return (
    <div className={fieldClassName(field)}>
      <label htmlFor={id}>{field.label}</label>
      <select id={id} disabled>
        <option value="">Selecione…</option>
      </select>
      {erro ? (
        <span role="alert" className="pci-field-error">Erro ao carregar opções.</span>
      ) : (
        <span>Carregando opções…</span>
      )}
    </div>
  );
}
