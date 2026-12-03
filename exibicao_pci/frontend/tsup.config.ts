import { defineConfig } from 'tsup';

// Pacote para bundlers. O paginas_pci não usa o dist: importa o
// código-fonte por alias (ver paginas_pci/frontend/vite.config.ts).
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  external: ['react', 'react-dom'],
});
