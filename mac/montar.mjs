// Hace el .dmg para el procesador de este Mac. Uso: npm run dist:mac
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { build } from 'electron-builder';

for (const f of ['traer-ffmpeg.mjs', 'montar.mjs']) execFileSync(process.execPath, [f], { stdio: 'inherit' });
await build({ mac: ['dmg'], publish: 'never', config: {
  electronVersion: '43.10.1',   // desde Electron 44 hace falta macOS 13
  dmg: { artifactName: `Atomic-Convert-\${version}-${process.arch === 'arm64' ? 'Apple-Silicon' : 'Intel'}.dmg` },
  // sin cuenta de Apple: firma local, la mínima para que arranque
  afterPack({ appOutDir }) {
    const app = join(appOutDir, 'Atomic Convert.app'), firmar = (...a) => execFileSync('codesign', a, { stdio: 'inherit' });
    firmar('--force', '-s', '-', join(app, 'Contents/Resources/ffmpeg'));
    firmar('--force', '--deep', '-s', '-', app);
    firmar('--verify', '--deep', '--strict', app);
  } } });
