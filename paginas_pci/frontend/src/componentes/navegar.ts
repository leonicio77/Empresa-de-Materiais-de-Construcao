/**
 * Navegação isolada num objeto para os testes poderem espioná-la
 * (no jsdom, `location.replace` não navega).
 */
export const navegacao = {
  /** Troca a entrada atual do histórico pela URL: o voltar não passa mais por ela. */
  substituir: (url: string): void => window.location.replace(url),
};
