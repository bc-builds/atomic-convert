// Baja el ffmpeg que va dentro de la app de Windows. En Mac y Linux se usa el que tengas instalado
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const HUELLA = '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77', destino = 'bin/win32/ffmpeg.exe';
if ((process.argv[2] ?? process.platform) === 'win32' && !existsSync(destino)) {
  const r = await fetch('https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-win32-x64.gz');
  if (!r.ok) throw Error(`No he podido bajar ffmpeg (${r.status})`);
  const gz = Buffer.from(await r.arrayBuffer());
  if (createHash('sha256').update(gz).digest('hex') !== HUELLA) throw Error('El ffmpeg bajado no es el esperado');
  mkdirSync('bin/win32', { recursive: true });
  writeFileSync(destino, gunzipSync(gz));
}
