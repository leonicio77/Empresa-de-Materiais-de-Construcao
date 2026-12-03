import type { AnchorHTMLAttributes, ButtonHTMLAttributes, CSSProperties } from 'react';
import type { Variante } from '../tipos';
import estilos from './ui.module.css';

export function classes(...nomes: (string | false | null | undefined)[]): string {
  return nomes.filter(Boolean).join(' ');
}

/** Ícone do Bootstrap Icons. Aceita "bi-house" ou "house". */
export function Icone({ nome, className, style }: { nome: string; className?: string; style?: CSSProperties }) {
  if (!nome) return null;
  const classe = nome.startsWith('bi-') ? nome : `bi-${nome}`;
  return <i className={classes('bi', classe, className)} style={style} aria-hidden="true" />;
}

export function Carregando({ texto = 'Carregando…' }: { texto?: string }) {
  return (
    <div className={estilos.carregando} role="status">
      <span className={estilos.spinner} />
      <span>{texto}</span>
    </div>
  );
}

export function SpinnerPequeno() {
  return <span className={estilos.spinnerPequeno} role="status" aria-label="Processando" />;
}

export function Vazio({ texto = 'Nenhum registro encontrado.' }: { texto?: string }) {
  return <p className={estilos.vazio}>{texto}</p>;
}

export function MensagemErro({ texto }: { texto: string }) {
  return (
    <div className={estilos.erro} role="alert">
      <Icone nome="bi-exclamation-triangle-fill" />
      <span>{texto}</span>
    </div>
  );
}

const MINUTO_MS = 60_000;
const HORA_MS = 60 * MINUTO_MS;
/** Enquanto atualiza, dados salvos há menos que isso não geram aviso (evita piscar em todo bloco). */
const AVISO_ATUALIZANDO_APOS_MS = 5 * MINUTO_MS;

const formatoData = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** "agora há pouco", "há 5 min", "há 2 h" ou "em 27/09/2026, 09:05". */
export function formatarIdade(salvoEm: number, agora = Date.now()): string {
  const idade = agora - salvoEm;
  if (idade < MINUTO_MS) return 'agora há pouco';
  if (idade < HORA_MS) return `há ${Math.floor(idade / MINUTO_MS)} min`;
  if (idade < 24 * HORA_MS) return `há ${Math.floor(idade / HORA_MS)} h`;
  return `em ${formatoData.format(salvoEm)}`;
}

/** Dados vindos do cache: de quando são e se a rede ainda pode atualizá-los. */
export function AvisoCache({ salvoEm, atualizando }: { salvoEm: number; atualizando: boolean }) {
  const agora = Date.now();
  if (atualizando && agora - salvoEm < AVISO_ATUALIZANDO_APOS_MS) return null;
  const idade = formatarIdade(salvoEm, agora);
  return (
    <p className={estilos.avisoCache} role="status">
      <Icone nome={atualizando ? 'bi-arrow-repeat' : 'bi-wifi-off'} />
      {atualizando ? `Dados salvos ${idade} — atualizando…` : `Sem conexão — exibindo dados salvos ${idade}.`}
    </p>
  );
}

export function classesBotao(variante: Variante = 'primario', extra?: string): string {
  return classes(estilos.botao, estilos[variante], extra);
}

type PropsBotao = ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante };

export function Botao({ variante, className, type = 'button', ...props }: PropsBotao) {
  return <button type={type} className={classesBotao(variante, className)} {...props} />;
}

type PropsLinkBotao = AnchorHTMLAttributes<HTMLAnchorElement> & { variante?: Variante };

export function LinkBotao({ variante, className, ...props }: PropsLinkBotao) {
  return <a className={classesBotao(variante, className)} {...props} />;
}

export { estilos as estilosUi };
