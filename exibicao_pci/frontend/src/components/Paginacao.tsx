import { formatarNumero } from '../formatadores/numeros';
import type { RespostaDados } from '../types/schema';

export function Paginacao({
  dados,
  recarregando,
  onPagina,
}: {
  dados: RespostaDados;
  recarregando: boolean;
  onPagina: (pagina: number) => void;
}) {
  const { pagina, total_paginas: totalPaginas, total } = dados;
  return (
    <div className="pci-exibicao-paginacao">
      <span role="status">
        {totalPaginas > 1 ? `Página ${pagina} de ${totalPaginas} · ` : ''}
        Total: {formatarNumero(total, 0)}
      </span>
      {totalPaginas > 1 && (
        <div className="pci-exibicao-paginacao-botoes">
          <button
            type="button"
            className="pci-exibicao-botao"
            disabled={recarregando || pagina <= 1}
            onClick={() => onPagina(pagina - 1)}
          >
            ‹ Anterior
          </button>
          <button
            type="button"
            className="pci-exibicao-botao"
            disabled={recarregando || pagina >= totalPaginas}
            onClick={() => onPagina(pagina + 1)}
          >
            Próxima ›
          </button>
        </div>
      )}
    </div>
  );
}
