import DOMPurify from 'dompurify';

/**
 * HTML vindo do admin (texto, card, alerta). É conteúdo de confiança
 * relativa — sanitizamos para que um erro de digitação ou colagem não
 * injete scripts/handlers. O bloco html_raw é o escape hatch e não passa aqui.
 */
export function htmlSeguro(html: string | undefined): { __html: string } {
  return { __html: DOMPurify.sanitize(html ?? '') };
}
