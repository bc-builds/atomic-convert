import type { Calidad } from '../formatos';
import { puente, type Salida } from '../puente';
import type { Trabajo } from './comun';

interface Ficha { segundos: number; video: string; pixeles: string; audio: string }
export function leerFicha(t: string): Ficha {
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(t);
  // la carátula de un mp3 también sale como «Video»: no cuenta
  const v = t.split('\n').find(l => /Stream #0.*Video:/.test(l) && !/attached pic/.test(l)) ?? '';
  return { segundos: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0,
    video: /Video: (\w+)/.exec(v)?.[1] ?? '', pixeles: /\b(yuvj?\d+p\w*|rgb\w*|bgr\w*|pal8|gray\w*|nv12)\b/.exec(v)?.[1] ?? '', audio: /Stream #0.*Audio: (\w+)/.exec(t)?.[1] ?? '' };
}

const SOLO_AUDIO = ['mp3', 'm4a', 'wav', 'flac', 'ogg', 'opus', 'aiff'];
const K: Record<Calidad, string> = { alta: '256k', media: '160k', ligera: '96k' };

/** Los argumentos de ffmpeg entre la entrada y la salida */
export function argumentos(a: string, q: Calidad, f: Ficha): string[] {
  const i = { alta: 0, media: 1, ligera: 2 }[q];
  if (SOLO_AUDIO.includes(a)) {
    const caratula = ['mp3', 'm4a', 'flac'].includes(a) && !f.video ? ['-map', '0:v?', '-c:v', 'copy', '-disposition:v', 'attached_pic'] : ['-vn'];
    const copia = q === 'alta' && ({ m4a: 'aac', mp3: 'mp3', opus: 'opus', ogg: 'vorbis', flac: 'flac' })[a] === f.audio;
    const codec = copia ? ['-c:a', 'copy'] : ({
      mp3: ['-c:a', 'libmp3lame', '-b:a', i ? K[q] : '320k'], m4a: ['-c:a', 'aac', '-b:a', K[q]], wav: ['-c:a', 'pcm_s16le'], aiff: ['-c:a', 'pcm_s16be'],
      flac: ['-c:a', 'flac'], ogg: ['-c:a', 'libvorbis', '-q:a', String([8, 5, 2][i])], opus: ['-c:a', 'libopus', '-b:a', K[q]],
    } as Record<string, string[]>)[a];
    return ['-map', '0:a:0', ...caratula, ...codec, ...(a === 'mp3' ? ['-id3v2_version', '3'] : [])];
  }
  if (a === 'gif') return ['-an', '-filter_complex',
    `[0:V:0]fps=${[15, 12, 10][i]},scale='min(${[720, 480, 320][i]},iw)':-2:flags=lanczos,split[x][y];[x]palettegen=stats_mode=diff[p];[y][p]paletteuse=dither=bayer:bayer_scale=4`];
  const mapa = ['-map', '0:V:0', '-map', '0:a:0?', '-sn', '-dn'];
  const par = ['-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-pix_fmt', 'yuv420p'];
  if (a === 'webm') {
    return [...mapa,
      ...(q === 'alta' && ['vp8', 'vp9', 'av1'].includes(f.video) ? ['-c:v', 'copy'] : ['-c:v', 'libvpx-vp9', '-crf', String([28, 34, 40][i]), '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '5', ...par]),
      ...(q === 'alta' && ['opus', 'vorbis'].includes(f.audio) ? ['-c:a', 'copy'] : ['-c:a', 'libopus', '-b:a', ['160k', '112k', '64k'][i]])];
  }
  if (a === 'avi') return [...mapa, '-c:v', 'mpeg4', '-vtag', 'xvid', '-q:v', String([3, 6, 10][i]), ...par, '-c:a', 'libmp3lame', '-b:a', ['192k', '128k', '96k'][i]];
  // mp4, mov y mkv: si lo de dentro ya vale se copia tal cual, al momento y sin perder nada
  const copiaV = q === 'alta' && (a === 'mkv' ? !!f.video && f.video !== 'gif' : f.video === 'h264' && /^yuvj?420p$/.test(f.pixeles));
  const copiaA = q === 'alta' && (a === 'mkv' ? !/^(pcm|$)/.test(f.audio) : ['aac', 'mp3'].includes(f.audio));
  return [...mapa, ...(copiaV ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String([19, 24, 30][i]), ...par]),
    ...(copiaA ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', ['192k', '128k', '96k'][i]]), ...(a === 'mkv' ? [] : ['-movflags', '+faststart'])];
}

export async function medios(t: Trabajo, nombre: string): Promise<Salida> {
  const f = leerFicha(await puente.mirar(t.ent.id));
  if (!f.video && !f.audio) throw Error('No encuentro vídeo ni sonido dentro. Puede que esté dañado.');
  if (SOLO_AUDIO.includes(t.a) && !f.audio) throw Error('Este vídeo no tiene sonido.');
  if (!SOLO_AUDIO.includes(t.a) && !f.video) throw Error('Dentro solo hay sonido: elige un formato de audio.');
  return puente.ffmpeg(t.ent.id, argumentos(t.a, t.calidad, f), nombre, s => t.avance(f.segundos ? Math.min(99, s / f.segundos * 100) : null));
}
