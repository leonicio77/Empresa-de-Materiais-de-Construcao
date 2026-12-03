/// <reference types="vitest/config" />
/// <reference types="node" />
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// O formulário vem do pacote @pci/formulario-dinamico, resolvido direto do
// código-fonte (o repo pode estar num drive de rede sem symlink, então nada
// de `file:`/workspaces). Rode `npm install` em formulario_pci/frontend
// antes do build: as dependências do pacote vêm do node_modules dele.
// O mesmo caminho está em tsconfig.json (`paths`), para o typecheck.
const formularioDinamico = fileURLToPath(
  new URL('../../formulario_pci/frontend/src/index.ts', import.meta.url),
);
// O campo QR Code do formulário usa o leitor do qrcode_pci, também pelo
// código-fonte (rode `npm install` em qrcode_pci/frontend). O .wasm vem de
// qrcode_pci/static/ via `new URL(…, import.meta.url)` e entra no bundle e
// no manifest (logo, no pré-cache do SW).
const leitorQRCode = fileURLToPath(
  new URL('../../qrcode_pci/frontend/src/index.ts', import.meta.url),
);
// A tabela do bloco "exibicao" vem do pacote @pci/exibicao-dados, também
// pelo código-fonte. Sem dependências de runtime além do React (dedupe
// abaixo), então não precisa de `npm install` lá para o build daqui.
const exibicaoDados = fileURLToPath(
  new URL('../../exibicao_pci/frontend/src/index.ts', import.meta.url),
);
// O bloco "anoty" usa a tela do anoty_pci (@pci/anoty), também pelo código-fonte.
// Só React em runtime (dedupe abaixo): não precisa de `npm install` lá.
const anoty = fileURLToPath(
  new URL('../../anoty_pci/frontend/src/index.ts', import.meta.url),
);

// O bundle é servido pelo Django via {% static %}. `base: './'` deixa as URLs
// de chunks e fontes relativas ao próprio arquivo, então funciona com
// qualquer STATIC_URL/FORCE_SCRIPT_NAME. O manifest é lido por paginas_pci/bundle.py.
export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: {
    alias: {
      '@pci/formulario-dinamico': formularioDinamico,
      '@pci/leitor-qrcode': leitorQRCode,
      '@pci/exibicao-dados': exibicaoDados,
      '@pci/anoty': anoty,
    },
    // Uma única cópia do React entre o páginas e o pacote.
    dedupe: ['react', 'react-dom'],
  },
  build: {
    outDir: '../static/paginas_pci/dist',
    emptyOutDir: true,
    manifest: true,
    rolldownOptions: {
      input: 'src/main.tsx',
    },
  },
  css: {
    modules: {
      generateScopedName: 'pci-[local]-[hash:base64:5]',
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    // Tudo que vem do node_modules do pacote de formulário passa pelo Vite
    // (e pelo `dedupe`); sem isso, react-hook-form & cia. carregariam a
    // cópia do React de lá e os hooks quebrariam ("invalid hook call").
    server: { deps: { inline: [/formulario_pci[\\/]frontend[\\/]node_modules/] } },
  },
});
