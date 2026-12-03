import type { ColunaSchema } from '../types/schema';

type Definir = (chave: string, valor: string) => void;

interface PropsFiltro {
  coluna: ColunaSchema;
  idPrefix: string;
  valores: Record<string, string>;
  onChange: Definir;
}

function Intervalo({ coluna, tipo, idPrefix, valores, onChange }: PropsFiltro & { tipo: 'number' | 'date' }) {
  const idRotulo = `${idPrefix}filtro-${coluna.name}`;
  const numero = tipo === 'number';
  return (
    <div className="pci-exibicao-filtro" role="group" aria-labelledby={idRotulo}>
      <span id={idRotulo} className="pci-exibicao-filtro-rotulo">
        {coluna.label}
      </span>
      <div className="pci-exibicao-intervalo">
        <input
          type={tipo}
          step={numero ? 'any' : undefined}
          className="pci-exibicao-entrada"
          aria-label={`${coluna.label}: a partir de`}
          placeholder={numero ? 'mín.' : undefined}
          value={valores[`${coluna.name}__gte`] ?? ''}
          onChange={(e) => onChange(`${coluna.name}__gte`, e.target.value)}
        />
        <span aria-hidden="true">a</span>
        <input
          type={tipo}
          step={numero ? 'any' : undefined}
          className="pci-exibicao-entrada"
          aria-label={`${coluna.label}: até`}
          placeholder={numero ? 'máx.' : undefined}
          value={valores[`${coluna.name}__lte`] ?? ''}
          onChange={(e) => onChange(`${coluna.name}__lte`, e.target.value)}
        />
      </div>
    </div>
  );
}

const OPCOES_BOOLEANO = [
  { value: 'true', label: 'Sim' },
  { value: 'false', label: 'Não' },
];

function FiltroColuna({ coluna, idPrefix, valores, onChange }: PropsFiltro) {
  const id = `${idPrefix}filtro-${coluna.name}`;
  const valor = valores[coluna.name] ?? '';

  switch (coluna.filtro) {
    case 'numero':
      return <Intervalo coluna={coluna} tipo="number" idPrefix={idPrefix} valores={valores} onChange={onChange} />;
    case 'data':
      return <Intervalo coluna={coluna} tipo="date" idPrefix={idPrefix} valores={valores} onChange={onChange} />;
    case 'booleano':
    case 'escolha': {
      const opcoes = coluna.filtro === 'booleano' ? OPCOES_BOOLEANO : (coluna.opcoes ?? []);
      return (
        <div className="pci-exibicao-filtro">
          <label htmlFor={id} className="pci-exibicao-filtro-rotulo">
            {coluna.label}
          </label>
          <select id={id} className="pci-exibicao-entrada" value={valor} onChange={(e) => onChange(coluna.name, e.target.value)}>
            <option value="">Todos</option>
            {opcoes.map((opcao) => (
              <option key={String(opcao.value)} value={String(opcao.value)}>
                {opcao.label}
              </option>
            ))}
          </select>
        </div>
      );
    }
    case 'texto':
      return (
        <div className="pci-exibicao-filtro">
          <label htmlFor={id} className="pci-exibicao-filtro-rotulo">
            {coluna.label}
          </label>
          <input
            id={id}
            type="search"
            className="pci-exibicao-entrada"
            value={valor}
            onChange={(e) => onChange(coluna.name, e.target.value)}
          />
        </div>
      );
    default:
      return null;
  }
}

/** Um controle por coluna filtrável, com o operador do tipo do campo (ver exibicao_pci/consulta.py). */
export function Filtros({
  id,
  colunas,
  idPrefix,
  valores,
  onChange,
  onLimpar,
}: {
  id: string;
  colunas: ColunaSchema[];
  idPrefix: string;
  valores: Record<string, string>;
  onChange: Definir;
  onLimpar: () => void;
}) {
  const ativos = Object.values(valores).some((v) => v.trim());
  return (
    <fieldset id={id} className="pci-exibicao-filtros">
      <legend className="pci-exibicao-sr">Filtros</legend>
      {colunas.map((coluna) => (
        <FiltroColuna key={coluna.name} coluna={coluna} idPrefix={idPrefix} valores={valores} onChange={onChange} />
      ))}
      <button type="button" className="pci-exibicao-botao" onClick={onLimpar} disabled={!ativos}>
        Limpar filtros
      </button>
    </fieldset>
  );
}
