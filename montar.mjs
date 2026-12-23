import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';

const comun = { bundle: true, logLevel: 'warning', target: 'es2022', minify: true, legalComments: 'none' };
rmSync('dist', { recursive: true, force: true });
await Promise.all([
  build({ ...comun, platform: 'node', format: 'cjs', external: ['electron'], outdir: 'dist', entryPoints: ['src/main.ts', 'src/preload.ts'] }),
  build({ ...comun, platform: 'browser', format: 'iife', outdir: 'dist/ui', entryPoints: ['ui/app.ts', 'ui/obrero.ts', 'ui/obrero-pdf.ts'],
    external: ['fs', 'path', 'crypto', 'module'], define: { global: 'globalThis', 'import.meta.url': '"https://app.invalid/"' }, inject: ['ui/buffer.ts'] }),
]);
cpSync('ui', 'dist/ui', { recursive: true, filter: f => !/\.ts$|motores/.test(f) });
cpSync('node_modules/@imagemagick/magick-wasm/dist/x86/magick.wasm', 'dist/ui/magick.wasm');
cpSync('node_modules/7z-wasm/7zz.wasm', 'dist/ui/7zz.wasm');
for (const d of ['cmaps', 'standard_fonts', 'wasm']) cpSync(`node_modules/pdfjs-dist/${d}`, `dist/ui/pdfjs/${d}`, { recursive: true });
