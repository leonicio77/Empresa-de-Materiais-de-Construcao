const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const formatoDataHora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** "2026-03-01" → "01/03/2026", sem passar por Date (que mudaria o dia conforme o fuso). */
export function formatarData(valor: unknown): string {
  const texto = String(valor);
  const partes = DATA_ISO.exec(texto.slice(0, 10));
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : texto;
}

/** ISO com fuso ("2026-03-10T14:30:00-03:00") → "10/03/2026, 14:30" no fuso de quem vê. */
export function formatarDataHora(valor: unknown): string {
  const data = new Date(String(valor));
  return Number.isNaN(data.getTime()) ? String(valor) : formatoDataHora.format(data);
}
