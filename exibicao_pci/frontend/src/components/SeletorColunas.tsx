import type { ColunaSchema } from '../types/schema';

/** Escolha das colunas visíveis (lembrada no aparelho por useColunasVisiveis). */
export function SeletorColunas({
  colunas,
  visiveis,
  onAlternar,
}: {
  colunas: ColunaSchema[];
  visiveis: ColunaSchema[];
  onAlternar: (nome: string) => void;
}) {
  const nomesVisiveis = new Set(visiveis.map((c) => c.name));
  return (
    <details className="pci-exibicao-colunas">
      <summary className="pci-exibicao-botao">Colunas</summary>
      <div className="pci-exibicao-colunas-lista">
        {colunas.map((coluna) => {
          const marcada = nomesVisiveis.has(coluna.name);
          return (
            <label key={coluna.name}>
              <input
                type="checkbox"
                checked={marcada}
                disabled={marcada && nomesVisiveis.size === 1}
                onChange={() => onAlternar(coluna.name)}
              />
              {coluna.label}
            </label>
          );
        })}
      </div>
    </details>
  );
}
