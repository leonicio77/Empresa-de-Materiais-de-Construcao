import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// O repo fica num drive de rede sem suporte a symlink, então a lib não pode
// ser instalada via `file:`/workspaces — resolvemos direto do código-fonte.
const libEntry = fileURLToPath(new URL('../src/index.ts', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@pci/formulario-dinamico': libEntry },
    // Garante uma única cópia do React entre playground e lib.
    dedupe: ['react', 'react-dom'],
    // Sem isso o Vite resolve o drive mapeado (Z:) para o caminho UNC
    // (\\NS18\...) e depois não encontra o index.html.
    preserveSymlinks: true,
  },
});
