import type { ReactNode } from 'react';
import { formatarTotal, formatarValor } from '../registry/formatadorRegistry';
import type { ColunaSchema, Linha, RespostaDados } from '../types/schema';
import { CabecalhoOrdenavel } from './CabecalhoOrdenavel';
import { cx } from './classes';

/**
 * Cada <td> leva `data-label` com o rótulo da coluna: no celular, o CSS do
 * host pode empilhar cada linha como um cartão ("Rótulo: valor").
 */
export function Tabela({
  colunas,
  dados,
  campoId,
  recarregando,
  acoesLinha,
  onOrdenar,
}: {
  colunas: ColunaSchema[];
  dados: RespostaDados;
  campoId: string;
  recarregando: boolean;
  acoesLinha?: (linha: Linha) => ReactNode;
  onOrdenar: (nome: string) => void;
}) {
  const totais = dados.totais ?? {};
  const comTotais = colunas.some((c) => c.totalizar && c.name in totais);

  return (
    <div className="pci-exibicao-tabela-wrapper" aria-busy={recarregando}>
      <table className="pci-exibicao-tabela">
        <thead>
          <tr>
            {colunas.map((coluna) => (
              <CabecalhoOrdenavel key={coluna.name} coluna={coluna} ordenar={dados.ordenar} onOrdenar={onOrdenar} />
            ))}
            {acoesLinha && (
              <th scope="col">
                <span className="pci-exibicao-sr">Ações</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {dados.linhas.map((linha, i) => (
            <tr key={String(linha[campoId] ?? i)}>
              {colunas.map((coluna) => (
                <td
                  key={coluna.name}
                  data-label={coluna.label}
                  className={cx('pci-exibicao-celula', `pci-exibicao-celula-${coluna.tipo}`)}
                >
                  {formatarValor(linha[coluna.name], coluna)}
                </td>
              ))}
              {acoesLinha && <td className="pci-exibicao-acoes">{acoesLinha(linha)}</td>}
            </tr>
          ))}
        </tbody>
        {comTotais && (
          <tfoot className="pci-exibicao-totais">
            <tr>
              {colunas.map((coluna) => (
                <td
                  key={coluna.name}
                  data-label={coluna.label}
                  className={cx('pci-exibicao-celula', `pci-exibicao-celula-${coluna.tipo}`)}
                >
                  {coluna.totalizar && coluna.name in totais ? formatarTotal(totais[coluna.name], coluna) : null}
                </td>
              ))}
              {acoesLinha && <td />}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
