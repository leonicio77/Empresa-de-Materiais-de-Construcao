import 'bootstrap-icons/font/bootstrap-icons.css';
import './estilos/base.css';
import './estilos/extensoes.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { ConfigApi } from './api';
import { donoAtual, garantirDonoDoCache } from './cache/dono';
import { prepararAparelho } from './cache/preparo';
import { definirDono } from './fila/fila';
import { ProvedorNotificacoes } from './componentes/Notificacoes';
import { Pagina } from './componentes/Pagina';
import { ProvedorPaginas } from './contexto';
import './hospedeira';
import type { DadosPagina } from './tipos';

/** Padrão herdado do renderer antigo: JWT salvo em localStorage "access_token". */
function authHeadersPadrao(): Record<string, string> {
  try {
    const token = localStorage.getItem('access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

const INTERVALO_PRECACHE_MS = 12 * 60 * 60 * 1000;

const CHAVE_PRECACHE = 'pci_precache_ts';

/**
 * O usuário do aparelho mudou: o SW apaga as páginas com permissão guardadas
 * (eram do anterior) e o pré-cache roda de novo, já com o novo usuário.
 */
function trocouDono() {
  try {
    localStorage.removeItem(CHAVE_PRECACHE);
  } catch {
    // Storage bloqueado: o pré-cache segue o intervalo normal.
  }
  navigator.serviceWorker?.controller?.postMessage({ type: 'PAGINAS_PCI_LIMPAR_RESTRITAS' });
}

/**
 * Pede ao Service Worker (plugin ou autônomo) para salvar todas as páginas
 * para uso offline. O pré-cache feito na instalação pode ter ocorrido antes
 * do login (páginas privadas voltam como redirect e são ignoradas); aqui o
 * usuário já está autenticado. No máximo uma vez a cada 12 h (ou logo depois
 * de trocar o usuário).
 */
function pedirPreCache() {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  const controlador = sw.controller;
  if (!controlador) {
    // Primeiro acesso: o SW ainda está instalando e assume a página depois
    // que ela carregou. Sem isto, as páginas só seriam salvas na próxima
    // navegação, e o app fechado logo após o login não abria offline.
    sw.addEventListener('controllerchange', pedirPreCache, { once: true });
    return;
  }
  try {
    const ultimo = Number(localStorage.getItem(CHAVE_PRECACHE) ?? 0);
    if (Date.now() - ultimo < INTERVALO_PRECACHE_MS) return;
    localStorage.setItem(CHAVE_PRECACHE, String(Date.now()));
  } catch {
    return;
  }
  controlador.postMessage({ type: 'PAGINAS_PCI_PRECACHE' });
}

function iniciar() {
  const raiz = document.getElementById('paginas-pci-root');
  const json = document.getElementById('paginas-pci-dados');
  if (!raiz || !json?.textContent) {
    console.error('paginas_pci: #paginas-pci-root ou #paginas-pci-dados ausente no HTML.');
    return;
  }

  const dados = JSON.parse(json.textContent) as DadosPagina;
  // Gancho de CSS para a app hospedeira: [data-modo="foco"] etc.
  raiz.dataset.modo = dados.pagina.modo;
  const api: ConfigApi = {
    urls: dados.urls,
    csrfToken: document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ?? '',
    getAuthHeaders: window.PaginasPCI?.getAuthHeaders ?? authHeadersPadrao,
  };

  // Antes de qualquer bloco ler o cache: dados de outro usuário não aparecem.
  const dono = donoAtual(api.getAuthHeaders());
  if (garantirDonoDoCache(dono)) trocouDono();
  // Antes de a fila ser esvaziada: só saem os envios deste usuário.
  definirDono(dono).catch(() => {});

  if (dados.aplicacao.cor_primaria) {
    document.documentElement.style.setProperty('--pci-cor-primaria', dados.aplicacao.cor_primaria);
  }

  createRoot(raiz).render(
    <StrictMode>
      <ProvedorPaginas api={api} pagina={{ url: dados.pagina.url, titulo: dados.pagina.titulo }}>
        <ProvedorNotificacoes>
          <Pagina dados={dados} />
        </ProvedorNotificacoes>
      </ProvedorPaginas>
    </StrictMode>,
  );

  window.addEventListener('load', () => {
    pedirPreCache();
    // Só com usuário: a preparação baixa o que ele pode abrir.
    if (donoAtual(api.getAuthHeaders())) prepararAparelho(api).catch(() => {});
  });
}

iniciar();
