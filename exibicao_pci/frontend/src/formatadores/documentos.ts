function digitos(valor: unknown): string {
  return String(valor).replace(/\D/g, '');
}

/** "12345678909" → "123.456.789-09"; outro tamanho fica como veio. */
export function formatarCpf(valor: unknown): string {
  const d = digitos(valor);
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : String(valor);
}

/** "11222333000181" → "11.222.333/0001-81"; outro tamanho fica como veio. */
export function formatarCnpj(valor: unknown): string {
  const d = digitos(valor);
  return d.length === 14
    ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
    : String(valor);
}

/** "11912345678" → "(11) 91234-5678", "1132345678" → "(11) 3234-5678"; outro tamanho fica como veio. */
export function formatarTelefone(valor: unknown): string {
  const d = digitos(valor);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return String(valor);
}
