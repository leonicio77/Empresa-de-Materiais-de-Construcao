import type { Eu, ItemMenu, ItemMenuRaiz, Menu } from '../tipos';

/** Itens com link: "#" é grupo (MenuItem sem página nem URL). */
export const URL_DE_GRUPO = '#';
export const MAX_ATALHOS = 4;
/** Barra do celular: grade fixa de 5 colunas, "Registrar" sempre na 3 e "Mais" sempre na 5. */
export const COLUNAS_DA_BARRA = 5;
export const COLUNA_REGISTRAR = 3;
/** Com "Registrar" no centro da barra: dois atalhos de um lado, um do outro, e "Mais". */
const ATALHOS_ANTES_DO_REGISTRAR = 2;
const MAX_ATALHOS_COM_REGISTRAR = 3;

function permitido(item: ItemMenu, eu: Eu | null): boolean {
  if (!item.permissao) return true;
  if (!eu) return false;
  return eu.superusuario || eu.permissoes.includes(item.permissao);
}

/**
 * Menu só com o que o usuário pode abrir. Sem os dados do usuário (ainda
 * carregando, ou offline sem cópia), só itens sem permissão. Esconder não
 * é segurança: a página e as APIs respondem 403.
 */
export function filtrarMenu(menu: Menu, eu: Eu | null): Menu {
  const itens: ItemMenuRaiz[] = [];
  for (const item of menu.itens) {
    if (!permitido(item, eu)) continue;
    const sub_itens = item.sub_itens.filter((s) => permitido(s, eu));
    if (item.url === URL_DE_GRUPO && sub_itens.length === 0) continue;
    itens.push({ ...item, sub_itens });
  }
  return { ...menu, itens };
}

/** Atalhos da barra inferior: os marcados; sem nenhum marcado, os primeiros itens com link. */
export function atalhosCelular(menu: Menu): ItemMenuRaiz[] {
  const comLink = menu.itens.filter((i) => i.url !== URL_DE_GRUPO);
  const marcados = comLink.filter((i) => i.fixo_celular);
  return (marcados.length > 0 ? marcados : comLink).slice(0, MAX_ATALHOS);
}

/**
 * Divide os atalhos em volta do "Registrar". Com ele, no máximo 3:
 * `A B [Registrar] C Mais`. O componente põe cada um na sua coluna da grade
 * (esquerda: 1 e 2; Registrar: 3; direita: 4; Mais: 5), então colunas sem item
 * ficam vazias e o Registrar não sai do centro. Sem ele, até 4 em sequência.
 */
export function distribuirBarra<T>(atalhos: readonly T[], temRegistrar: boolean): { esquerda: T[]; direita: T[] } {
  if (!temRegistrar) return { esquerda: atalhos.slice(0, MAX_ATALHOS), direita: [] };
  return {
    esquerda: atalhos.slice(0, ATALHOS_ANTES_DO_REGISTRAR),
    direita: atalhos.slice(ATALHOS_ANTES_DO_REGISTRAR, MAX_ATALHOS_COM_REGISTRAR),
  };
}
