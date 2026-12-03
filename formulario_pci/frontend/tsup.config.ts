import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Options } from 'tsup';

// O leitor de QR Code vem do código-fonte do qrcode_pci (mesmo padrão de
// alias do paginas_pci/frontend/vite.config.ts) e entra no pacote
// (noExternal). O mesmo caminho está em tsconfig.json e vitest.config.ts.
// Rode `npm install` em qrcode_pci/frontend antes do build.
const qrcodePci = (caminho: string) => fileURLToPath(new URL(`../../qrcode_pci/${caminho}`, import.meta.url));
const leitorQRCode = qrcodePci('frontend/src/index.ts');

type Plugin = NonNullable<Options['esbuildPlugins']>[number];

/**
 * No código-fonte, o .wasm é apontado para static/qrcode_pci/; dentro do
 * pacote ele fica no dist, ao lado do bundle (copiado em onSuccess).
 * Bundlers que consomem o dist (Vite, webpack 5) reconhecem o
 * `new URL(…, import.meta.url)` e copiam o .wasm para o build deles.
 */
const wasmNoDist: Plugin = {
  name: 'pci-leitor-qrcode-wasm-no-dist',
  setup(build) {
    build.onResolve({ filter: /^\.\/urlWasm$/ }, (args) =>
      /qrcode_pci[\\/]frontend[\\/]src$/.test(args.resolveDir)
        ? { path: 'urlWasm', namespace: 'pci-leitor-qrcode' }
        : undefined,
    );
    build.onLoad({ filter: /.*/, namespace: 'pci-leitor-qrcode' }, () => ({
      loader: 'ts',
      contents:
        "export function urlWasmPadrao(): string { return new URL('./zxing_reader.wasm', import.meta.url).href; }",
    }));
  },
};

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  external: ['react', 'react-dom'],
  noExternal: ['@pci/leitor-qrcode'],
  esbuildPlugins: [wasmNoDist],
  esbuildOptions(options, { format }) {
    options.alias = { ...options.alias, '@pci/leitor-qrcode': leitorQRCode };
    // No CJS não há import.meta: o .wasm do ponyfill só é achado no build ESM
    // (o que bundlers usam). O BarcodeDetector nativo funciona nos dois.
    if (format === 'cjs') options.logOverride = { ...options.logOverride, 'empty-import-meta': 'silent' };
  },
  // CSS opcional do modal (@pci/formulario-dinamico/qrcode.css) e o .wasm do leitor.
  onSuccess: async () => {
    copyFileSync(qrcodePci('frontend/src/qrcode.css'), 'dist/qrcode.css');
    copyFileSync(qrcodePci('static/qrcode_pci/zxing_reader.wasm'), 'dist/zxing_reader.wasm');
  },
});
