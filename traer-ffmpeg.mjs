// Baja el ffmpeg que va dentro de la app de Windows y de la de Mac. En Linux se usa el que tengas instalado
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const JELLYFIN = 'https://github.com/jellyfin/jellyfin-ffmpeg/releases/download/v8.1.4-1/jellyfin-ffmpeg_8.1.4-1_portable_';
const DE = {
  win32: ['https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-win32-x64.gz', '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77'],
  'darwin-arm64': [JELLYFIN + 'macarm64-gpl.tar.xz', '351dd6c83ddf1645faf00e837160ee8f63f64b34722baf593aa10c84c6471d7f'],
  'darwin-x64': [JELLYFIN + 'mac64-gpl.tar.xz', 'e91cdda8946919856b37df984298dedd7ef5ee41ab1f763236179af131e23cb5'],
};
const para = process.argv[2] ?? process.platform, win = para === 'win32', dir = `bin/${para}`, destino = `${dir}/ffmpeg${win ? '.exe' : ''}`;
const [url, huella] = DE[win ? para : `${para}-${process.arch}`] ?? [];
if (url && !existsSync(destino)) {
  const r = await fetch(url);
  if (!r.ok) throw Error(`No he podido bajar ffmpeg (${r.status})`);
  const datos = Buffer.from(await r.arrayBuffer());
  if (createHash('sha256').update(datos).digest('hex') !== huella) throw Error('El ffmpeg bajado no es el esperado');
  mkdirSync(dir, { recursive: true });
  if (win) writeFileSync(destino, gunzipSync(datos));
  else {
    writeFileSync(`${dir}/ffmpeg.tar.xz`, datos);
    execFileSync('tar', ['xJf', 'ffmpeg.tar.xz', 'ffmpeg'], { cwd: dir });
    rmSync(`${dir}/ffmpeg.tar.xz`);
  }
}
