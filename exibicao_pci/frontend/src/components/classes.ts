export function cx(...nomes: (string | false | null | undefined)[]): string {
  return nomes.filter(Boolean).join(' ');
}

/** `config.largura` da coluna ("8rem", "120px") vira largura mínima do cabeçalho. */
export function larguraDaColuna(config: Record<string, unknown>): { minWidth: string } | undefined {
  return typeof config.largura === 'string' ? { minWidth: config.largura } : undefined;
}
