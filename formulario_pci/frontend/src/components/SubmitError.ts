export type MensagensErro = string | string[];

/**
 * 400 do serializer DRF: `{ campo: ["msg"], itens: [{}, {qtd: ["msg"]}] }`.
 * Num bloco inline, lista de strings = erro do bloco; lista de objetos = erro por linha.
 */
export type FieldErrors = Record<string, MensagensErro | Record<string, MensagensErro>[]>;

export interface ErroNoCaminho {
  /** `campo`, `itens.1.qtd` ou `itens.root` (erro do bloco). */
  caminho: string;
  mensagem: string;
}

const juntar = (mensagens: MensagensErro) => (Array.isArray(mensagens) ? mensagens.join(' ') : mensagens);

export function achatarErros(erros: FieldErrors, nomesInline: Set<string>): ErroNoCaminho[] {
  const resultado: ErroNoCaminho[] = [];
  const incluir = (caminho: string, mensagens: MensagensErro) => {
    const mensagem = juntar(mensagens);
    if (mensagem) resultado.push({ caminho, mensagem });
  };
  for (const [nome, valor] of Object.entries(erros)) {
    if (!nomesInline.has(nome)) {
      incluir(nome, valor as MensagensErro);
      continue;
    }
    // Bloco inline: strings são erros do bloco; objetos, erros por linha (o índice é a posição na lista).
    const itens: unknown[] = Array.isArray(valor) ? valor : [valor];
    const doBloco: string[] = [];
    itens.forEach((item, indice) => {
      if (item !== null && typeof item === 'object') {
        for (const [campo, mensagens] of Object.entries(item as Record<string, MensagensErro>)) {
          incluir(`${nome}.${indice}.${campo}`, mensagens);
        }
      } else if (typeof item === 'string') {
        doBloco.push(item);
      }
    });
    incluir(`${nome}.root`, doBloco);
  }
  return resultado;
}

/**
 * Erro de envio com erros por campo — ex.: o 400 de um serializer DRF,
 * `{ campo: ["mensagem"], non_field_errors: [...] }`. Lance-o em onSubmit
 * para o DynamicForm mostrar cada mensagem junto do seu campo.
 *
 * O DynamicForm reconhece qualquer Error com `fieldErrors` (não só esta
 * classe), então quem envia não precisa importar o pacote para isso.
 */
export class SubmitError extends Error {
  constructor(
    message: string,
    readonly fieldErrors: FieldErrors = {}
  ) {
    super(message);
    this.name = 'SubmitError';
  }
}

export function getFieldErrors(error: unknown): FieldErrors {
  const fieldErrors = (error as { fieldErrors?: unknown } | null)?.fieldErrors;
  return fieldErrors && typeof fieldErrors === 'object' ? (fieldErrors as FieldErrors) : {};
}
