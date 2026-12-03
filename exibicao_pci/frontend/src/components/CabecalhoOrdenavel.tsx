import type { ColunaSchema } from '../types/schema';
import { larguraDaColuna } from './classes';

type Direcao = 'ascending' | 'descending' | 'none';

function direcao(nome: string, ordenar: string): Direcao {
  if (ordenar === nome) return 'ascending';
  if (ordenar === `-${nome}`) return 'descending';
  return 'none';
}

const SETAS: Record<Direcao, string> = { ascending: '▲', descending: '▼', none: '↕' };

/** `ordenar` = a ordenação que o servidor aplicou (RespostaDados.ordenar). */
export function CabecalhoOrdenavel({
  coluna,
  ordenar,
  onOrdenar,
}: {
  coluna: ColunaSchema;
  ordenar: string;
  onOrdenar: (nome: string) => void;
}) {
  if (!coluna.ordenavel) {
    return (
      <th scope="col" style={larguraDaColuna(coluna.config)}>
        {coluna.label}
      </th>
    );
  }
  const atual = direcao(coluna.name, ordenar);
  return (
    <th scope="col" aria-sort={atual} style={larguraDaColuna(coluna.config)}>
      <button type="button" className="pci-exibicao-ordenar" onClick={() => onOrdenar(coluna.name)}>
        {coluna.label}
        <span className="pci-exibicao-seta" aria-hidden="true">
          {SETAS[atual]}
        </span>
      </button>
    </th>
  );
}
