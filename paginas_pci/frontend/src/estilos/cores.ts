import type { CSSProperties } from 'react';
import type { Cor } from '../tipos';

/**
 * Converte um token da paleta (ou hex) nas variáveis --pci-cor,
 * --pci-cor-claro e --pci-cor-escuro, consumidas pelo CSS dos blocos.
 */
export function variaveisDeCor(cor: Cor): CSSProperties {
  if (cor.startsWith('#')) {
    return {
      '--pci-cor': cor,
      '--pci-cor-claro': `color-mix(in srgb, ${cor} 15%, white)`,
      '--pci-cor-escuro': `color-mix(in srgb, ${cor} 70%, black)`,
    } as CSSProperties;
  }
  return {
    '--pci-cor': `var(--pci-${cor})`,
    '--pci-cor-claro': `var(--pci-${cor}-claro)`,
    '--pci-cor-escuro': `var(--pci-${cor}-escuro)`,
  } as CSSProperties;
}

/** Paleta usada nos gráficos quando o datasource não informa `cores`. */
export const CORES_GRAFICO = [
  '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#06B6D4', '#EC4899', '#F97316',
];
