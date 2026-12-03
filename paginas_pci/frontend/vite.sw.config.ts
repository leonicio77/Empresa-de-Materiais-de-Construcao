/// <reference types="node" />
import { defineConfig } from 'vite';

// Segundo build: só a fila offline, como script clássico (IIFE), para ser
// embutido no sw.js (importScripts não carrega módulos ES). Sem hash: o
// sw.js muda de conteúdo quando este arquivo muda, e isso já atualiza o SW.
export default defineConfig({
  build: {
    outDir: '../static/paginas_pci/dist-sw',
    emptyOutDir: true,
    lib: {
      entry: 'src/fila/sw.ts',
      name: 'PaginasPCIFila',
      formats: ['iife'],
      fileName: () => 'fila-sw.js',
    },
  },
});
