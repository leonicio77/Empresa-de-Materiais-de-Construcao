import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Leitor de QR Code pelo código-fonte do qrcode_pci (ver tsup.config.ts).
const leitorQRCode = fileURLToPath(new URL('../../qrcode_pci/frontend/src/index.ts', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    preserveSymlinks: true,
    alias: { '@pci/leitor-qrcode': leitorQRCode },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    globals: false,
  },
});
