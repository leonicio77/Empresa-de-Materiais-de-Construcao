import { Icone } from '../componentes/ui';
import { variaveisDeCor } from '../estilos/cores';
import type { BlocoDoTipo } from '../tipos';
import estilos from './blocos.module.css';
import { htmlSeguro } from './html';

export function Texto({ bloco }: { bloco: BlocoDoTipo<'texto'> }) {
  return <div className={estilos.prosa} dangerouslySetInnerHTML={htmlSeguro(bloco.config.conteudo)} />;
}

export function Imagem({ bloco }: { bloco: BlocoDoTipo<'imagem'> }) {
  const { src, alt = '', legenda } = bloco.config;
  if (!src) return null;
  return (
    <figure className={estilos.figura}>
      <img src={src} alt={alt} loading="lazy" />
      {legenda && <figcaption>{legenda}</figcaption>}
    </figure>
  );
}

export function Card({ bloco }: { bloco: BlocoDoTipo<'card'> }) {
  const { conteudo, icone, cor } = bloco.config;
  return (
    <div className={estilos.card} style={variaveisDeCor(cor)}>
      {icone && <Icone nome={icone} className={estilos.cardIcone} />}
      <div className={estilos.prosa} dangerouslySetInnerHTML={htmlSeguro(conteudo)} />
    </div>
  );
}

const ICONES_ALERTA = {
  info: 'bi-info-circle-fill',
  success: 'bi-check-circle-fill',
  warning: 'bi-exclamation-triangle-fill',
  danger: 'bi-x-circle-fill',
} as const;

export function Alerta({ bloco }: { bloco: BlocoDoTipo<'alerta'> }) {
  const tipo = bloco.config.tipo_alerta && bloco.config.tipo_alerta in ICONES_ALERTA
    ? bloco.config.tipo_alerta
    : 'info';
  return (
    <div className={`${estilos.alerta} ${estilos[`alerta_${tipo}`]}`} role={tipo === 'danger' ? 'alert' : 'note'}>
      <Icone nome={ICONES_ALERTA[tipo]} className={estilos.alertaIcone} />
      <div dangerouslySetInnerHTML={htmlSeguro(bloco.config.conteudo)} />
    </div>
  );
}

export function Separador() {
  return <hr className={estilos.separador} />;
}

/** Escape hatch do admin: HTML livre, sem sanitização. */
export function HtmlRaw({ bloco }: { bloco: BlocoDoTipo<'html_raw'> }) {
  return <div dangerouslySetInnerHTML={{ __html: bloco.config.conteudo ?? '' }} />;
}
