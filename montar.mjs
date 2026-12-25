import { build } from 'esbuild';
import { cpSync, rmSync, writeFileSync } from 'node:fs';

const comun = { bundle: true, logLevel: 'warning', target: 'es2022', minify: true, legalComments: 'none' };
rmSync('dist', { recursive: true, force: true });
await Promise.all([
  build({ ...comun, platform: 'node', format: 'cjs', external: ['electron'], outdir: 'dist', entryPoints: ['src/main.ts', 'src/preload.ts'] }),
  build({ ...comun, platform: 'browser', format: 'iife', outdir: 'dist/ui', entryPoints: ['ui/app.ts', 'ui/obrero.ts', 'ui/obrero-pdf.ts'],
    external: ['fs', 'path', 'crypto', 'module'], define: { global: 'globalThis', 'import.meta.url': '"https://app.invalid/"' }, inject: ['ui/buffer.ts'] }),
]);
cpSync('ui', 'dist/ui', { recursive: true, filter: f => !/\.ts$|motores|novedades/.test(f) });
cpSync('node_modules/@imagemagick/magick-wasm/dist/x86/magick.wasm', 'dist/ui/magick.wasm');
cpSync('node_modules/7z-wasm/7zz.wasm', 'dist/ui/7zz.wasm');
cpSync('node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm', 'dist/ui/qpdf.wasm');
for (const d of ['cmaps', 'standard_fonts', 'wasm']) cpSync(`node_modules/pdfjs-dist/${d}`, `dist/ui/pdfjs/${d}`, { recursive: true });

// «Convertir con Atomic Convert» al hacer clic derecho en Windows, solo en lo que la app sabe abrir. Lo pone el instalador y lo quita al desinstalar
const f = await build({ entryPoints: ['ui/formatos.ts'], bundle: true, format: 'esm', write: false });
const { EXTENSIONES } = await import('data:text/javascript;base64,' + Buffer.from(f.outputFiles[0].contents).toString('base64'));
const clave = x => `"Software\\Classes\\SystemFileAssociations\\.${x}\\shell\\AtomicConvert"`;
const REFRESCAR = `  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'`;
writeFileSync('dist/menu.nsh', '\ufeff' + ['!macro customInstall', ...EXTENSIONES.flatMap(x => [
  `  WriteRegStr HKCU ${clave(x)} "" "Convertir con Atomic Convert"`,
  `  WriteRegStr HKCU ${clave(x)} "Icon" "$INSTDIR\\\${APP_EXECUTABLE_FILENAME},0"`,
  `  WriteRegStr HKCU ${clave(x)} "MultiSelectModel" "Player"`,   // si no, con más de 15 archivos Windows lo esconde
  `  WriteRegStr HKCU ${clave(x).slice(0, -1)}\\command" "" '"$INSTDIR\\\${APP_EXECUTABLE_FILENAME}" "%1"'`,
]), REFRESCAR, '!macroend', '!macro customUnInstall', ...EXTENSIONES.map(x => `  DeleteRegKey HKCU ${clave(x)}`), REFRESCAR, '!macroend', ''].join('\r\n'));
