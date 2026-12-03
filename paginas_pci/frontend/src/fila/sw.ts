/**
 * Entrada do build da fila para o Service Worker (vite.sw.config.ts →
 * static/paginas_pci/dist-sw/fila-sw.js, IIFE que define `PaginasPCIFila`).
 * O paginas_pci/sw.js embute o arquivo e chama `esvaziar` no evento "sync".
 */
export { esvaziar } from './esvaziar';
export { lerDono } from './armazenamento';
