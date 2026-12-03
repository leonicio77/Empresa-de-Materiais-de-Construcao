import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Como o playground do formulario_pci: o repo pode estar num drive de rede
// sem symlink, então a lib é resolvida direto do código-fonte.
const libEntry = fileURLToPath(new URL('../src/index.ts', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@pci/exibicao-dados': libEntry },
    dedupe: ['react', 'react-dom'],
    preserveSymlinks: true,
  },
});
