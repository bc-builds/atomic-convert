import type { Calidad } from '../formatos';
import { puente, type Salida } from '../puente';
import { reloj } from '../recortar';
import type { Trabajo } from './comun';
import { conCalidad, conCaudal, GRAFICAS, SALE } from './grafica';

/** `entera`: sin recortar, así que lo de dentro se puede copiar tal cual */
interface Ficha { segundos: number; bytes: number; entera: boolean; video: string; pixeles: string; ancho: number; alto: number; fps: number; audio: string }
export function leerFicha(t: string): Ficha {
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(t);
  // la carátula de un mp3 también sale como «Video»: no cuenta
  const v = t.split('\n').find(l => /Stream #0.*Video:/.test(l) && !/attached pic/.test(l)) ?? '';
  return { segundos: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, bytes: 0, entera: true,
    video: /Video: (\w+)/.exec(v)?.[1] ?? '', pixeles: /\b(yuvj?\d+p\w*|rgb\w*|bgr\w*|pal8|gray\w*|nv12)\b/.exec(v)?.[1] ?? '',
    ancho: +(/, (\d{2,5})x\d{2,5}\b/.exec(v)?.[1] ?? 1280), alto: +(/, \d{2,5}x(\d{2,5})\b/.exec(v)?.[1] ?? 720), fps: +(/([\d.]+) fps/.exec(v)?.[1] ?? 30), audio: /Stream #0.*Audio: (\w+)/.exec(t)?.[1] ?? '' };
}

const SOLO_AUDIO = ['mp3', 'm4a', 'wav', 'flac', 'ogg', 'opus', 'aiff'];
const K: Record<Calidad, string> = { alta: '256k', media: '160k', ligera: '96k' };

const gif = (ancho: number, fps: number) => ['-an', '-filter_complex',
  `[0:V:0]fps=${fps},scale='min(${ancho},iw)':-2:flags=lanczos,split[x][y];[x]palettegen=stats_mode=diff[p];[y][p]paletteuse=dither=bayer:bayer_scale=4`];

/** Los argumentos de ffmpeg entre la entrada y la salida */
export function argumentos(a: string, q: Calidad, f: Ficha, grafica = ''): string[] {
  const i = { alta: 0, media: 1, ligera: 2 }[q];
  if (SOLO_AUDIO.includes(a)) {
    const caratula = ['mp3', 'm4a', 'flac'].includes(a) && !f.video ? ['-map', '0:v?', '-c:v', 'copy', '-disposition:v', 'attached_pic'] : ['-vn'];
    const copia = q === 'alta' && (f.entera || a === 'mp3' || a === 'm4a') && ({ m4a: 'aac', mp3: 'mp3', opus: 'opus', ogg: 'vorbis', flac: 'flac' })[a] === f.audio;
    const codec = copia ? ['-c:a', 'copy'] : ({
      mp3: ['-c:a', 'libmp3lame', '-b:a', i ? K[q] : '320k'], m4a: ['-c:a', 'aac', '-b:a', K[q]], wav: ['-c:a', 'pcm_s16le'], aiff: ['-c:a', 'pcm_s16be'],
      flac: ['-c:a', 'flac'], ogg: ['-c:a', 'libvorbis', '-q:a', String([8, 5, 2][i])], opus: ['-c:a', 'libopus', '-b:a', K[q]],
    } as Record<string, string[]>)[a];
    return ['-map', '0:a:0', ...caratula, ...codec, ...(a === 'mp3' ? ['-id3v2_version', '3'] : [])];
  }
  if (a === 'gif') return gif([720, 480, 320][i], [15, 12, 10][i]);
  const mapa = ['-map', '0:V:0', '-map', '0:a:0?', '-sn', '-dn'];
  const par = ['-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-pix_fmt', 'yuv420p'];
  if (a === 'webm') {
    return [...mapa,
      ...(q === 'alta' && f.entera && ['vp8', 'vp9', 'av1'].includes(f.video) ? ['-c:v', 'copy'] : ['-c:v', 'libvpx-vp9', '-crf', String([28, 34, 40][i]), '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '5', ...par]),
      ...(q === 'alta' && f.entera && ['opus', 'vorbis'].includes(f.audio) ? ['-c:a', 'copy'] : ['-c:a', 'libopus', '-b:a', ['160k', '112k', '64k'][i]])];
  }
  if (a === 'avi') return [...mapa, '-c:v', 'mpeg4', '-vtag', 'xvid', '-q:v', String([3, 6, 10][i]), ...par, '-c:a', 'libmp3lame', '-b:a', ['192k', '128k', '96k'][i]];
  // copiar solo sabe cortar en algunos fotogramas: para que el recorte sea exacto hay que rehacerlo
  // mp4, mov y mkv: si lo de dentro ya vale se copia tal cual, al momento y sin perder nada
  const copiaV = q === 'alta' && f.entera && (a === 'mkv' ? !!f.video && f.video !== 'gif' : f.video === 'h264' && /^yuvj?420p$/.test(f.pixeles));
  const copiaA = q === 'alta' && f.entera && (a === 'mkv' ? !/^(pcm|$)/.test(f.audio) : ['aac', 'mp3'].includes(f.audio));
  return [...mapa, ...(copiaV ? ['-c:v', 'copy'] : grafica ? [...conCalidad(grafica, i), ...par.slice(0, -1), 'nv12'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String([19, 24, 30][i]), ...par]),
    ...(copiaA ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', ['192k', '128k', '96k'][i]]), ...(a === 'mkv' ? [] : ['-movflags', '+faststart'])];
}

export async function medios(t: Trabajo, nombre: string): Promise<Salida> {
  const f = leerFicha(await puente.mirar(t.ent.id));
  if (!f.video && !f.audio) throw Error('No encuentro vídeo ni sonido dentro. Puede que esté dañado.');
  if (SOLO_AUDIO.includes(t.a) && !f.audio) throw Error('Este vídeo no tiene sonido.');
  if (!SOLO_AUDIO.includes(t.a) && !f.video) throw Error('Dentro solo hay sonido: elige un formato de audio.');
  f.bytes = t.ent.bytes;
  let trozo = null;
  if (t.corte) {
    const { desde, hasta } = t.corte, total = f.segundos, fin = Math.min(hasta || Infinity, total || Infinity);
    if (total && desde >= total) throw Error(`Solo dura ${reloj(total)}: el recorte empieza después.`);
    if (!isFinite(fin)) throw Error('No sé cuánto dura: pon también hasta dónde recortar.');
    trozo = { desde, dura: Math.round((fin - desde) * 1000) / 1000 };
    Object.assign(f, { segundos: trozo.dura, entera: false, bytes: total ? t.ent.bytes * trozo.dura / total : t.ent.bytes });
  }
  const correr = (pasadas: string[][]) => puente.ffmpeg(t.ent.id, pasadas, nombre, t.tope, trozo,
    (s, i) => {
      const primera = pasadas.length < 2 ? 1 : t.a === 'webm' ? .27 : .5, x = Math.min(1, s / f.segundos);   // en webm la segunda pasada tarda casi el triple
      t.avance(f.segundos ? Math.min(99, (i ? primera + (1 - primera) * x : primera * x) * 100) : null);
    });
  const hacer = (g: string) => t.tope ? conTope(t, f, correr, g) : correr([argumentos(t.a, t.calidad, f, g)]);
  const g = SALE.includes(t.a) ? t.grafica : '';
  let con = g && argumentos(t.a, t.calidad, f, g).includes(g) || (g && t.tope) ? `con la gráfica ${GRAFICAS[g].marca}` : '';
  const r = await hacer(g).catch(e => {   // un vídeo enorme o un controlador viejo: el procesador puede con todo
    if (!con || !/^ffmpeg/.test((e as Error).message)) throw e;
    con = 'con el procesador: la gráfica no ha podido';
    return hacer('');
  });
  if ('sobra' in r) throw Error(`No he conseguido que baje de ${enMB(t.tope)}. Prueba con un poco más.`);
  return con ? { ...r, con } : r;
}

// ---- que no pase de tantos MB ----
const enMB = (b: number) => `${String(+(b / 1e6).toPrecision(2)).replace('.', ',')} MB`;
type Resultado = Awaited<ReturnType<typeof puente.ffmpeg>>;

async function conTope(t: Trabajo, f: Ficha, correr: (pasadas: string[][]) => Promise<Resultado>, grafica: string): Promise<Resultado> {
  if (!f.segundos) throw Error('No sé cuánto dura, así que no puedo calcular el tamaño. Prueba con otra calidad.');
  let r: Resultado = { sobra: 0 };
  if (t.a === 'gif') {   // un gif no se puede calcular: se prueba y se va encogiendo
    let ancho = Math.min(720, f.ancho);
    for (const fps of [15, 12, 10, 10, 10, 8, 8]) {
      r = await correr([gif(ancho, fps)]);
      if (!('sobra' in r)) return r;
      ancho = Math.floor(ancho * Math.min(.9, Math.sqrt(t.tope / r.sobra) * .97) / 2) * 2;
      if (ancho < 100) break;
    }
    throw Error(`Un GIF tan largo no cabe en ${enMB(t.tope)}. En MP4 ocupa muchísimo menos.`);
  }
  const alta = argumentos(t.a, 'alta', f);
  if (f.bytes <= t.tope && alta.every((x, i) => !/^-c:/.test(alta[i - 1] ?? '') || x === 'copy')) {   // si ya cabe, tal cual
    r = await correr([alta]);
    if (!('sobra' in r)) return r;
  }
  let hueco = t.tope * .97;   // lo que gasta el propio contenedor
  for (let i = 0; i < 6; i++) {
    r = await correr(repartir(t, f, hueco, grafica));
    if (!('sobra' in r)) return r;
    hueco *= t.tope / r.sobra * .96;
  }
  return r;
}

const CODEC_AUDIO: Record<string, [codec: string, min: number, max: number]> = {
  mp3: ['libmp3lame', 32, 320], m4a: ['aac', 24, 256], opus: ['libopus', 12, 256], ogg: ['libvorbis', 48, 256] };
const MP3 = [320, 256, 224, 192, 160, 128, 112, 96, 80, 64, 56, 48, 40, 32];

/** Reparte los bytes entre imagen y sonido, y encoge la imagen si con lo que toca se iba a ver a cuadros */
function repartir(t: Trabajo, f: Ficha, bytes: number, grafica: string): string[][] {
  const total = bytes * 8 / f.segundos / 1000;   // kbit/s
  const exigir = (min: number) => { if (total < min) throw Error(`Dura demasiado para ${enMB(t.tope)}. Prueba con ${enMB(Math.max(min * 1000 / 8 * f.segundos * 1.12, t.tope * 1.2))} o más.`); };
  if (SOLO_AUDIO.includes(t.a)) {
    const [codec, min, max] = CODEC_AUDIO[t.a];
    exigir(min);
    const k = t.a === 'mp3' ? MP3.find(x => x <= total)! : Math.floor(Math.min(total, max));
    return [['-map', '0:a:0', '-vn', '-c:a', codec, '-b:a', k + 'k', ...(k < 64 ? ['-ac', '1'] : []), ...(t.a === 'mp3' ? ['-id3v2_version', '3'] : [])]];
  }
  exigir(f.audio ? 92 : 60);
  const sonido = f.audio ? Math.round(Math.min(160, Math.max(32, total * .15))) : 0;
  const imagen = Math.round(Math.min(total - sonido, Math.max(1000, f.bytes * 8 / f.segundos / 1000 * 1.6)));   // más que el original no arregla nada
  const punto = ({ webm: .035, avi: .14 })[t.a] ?? (grafica ? .075 : .055);   // bits por píxel con los que cada códec se ve bien
  const escala = (fps: number) => Math.min(1, Math.sqrt(imagen * 1000 / (punto * f.ancho * f.alto * fps)));
  const lento = f.fps > 31 && escala(f.fps) < .8, k = Math.min(1, Math.max(escala(lento ? 30 : f.fps), 240 / Math.min(f.ancho, f.alto)));
  const v = [...(grafica ? conCaudal(grafica, imagen) : t.a === 'webm' ? ['-c:v', 'libvpx-vp9', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '5']
    : t.a === 'avi' ? ['-c:v', 'mpeg4', '-vtag', 'xvid'] : ['-c:v', 'libx264', '-preset', 'faster']),
    ...(grafica ? [] : ['-b:v', imagen + 'k']), '-vf', `${lento ? 'fps=30,' : ''}scale=trunc(iw*${k.toFixed(4)}/2)*2:trunc(ih*${k.toFixed(4)}/2)*2`, '-pix_fmt', grafica ? 'nv12' : 'yuv420p',
    // que las dos pasadas cuenten los mismos fotogramas: con uno de más, x264 se queda colgado. Pasa al recortar y con vídeos de móvil
    ...(t.a === 'avi' ? [] : ['-fps_mode', 'vfr'])];
  const medir = [['-map', '0:V:0', '-an', '-sn', '-dn', ...v]];   // el códec del avi revienta con dos pasadas si va justo, y las gráficas miden por su cuenta
  return [...(t.a === 'avi' || grafica ? [] : medir),
    ['-map', '0:V:0', '-map', '0:a:0?', '-sn', '-dn', ...v, '-c:a', ({ webm: 'libopus', avi: 'libmp3lame' })[t.a] ?? 'aac',
      '-b:a', (t.a === 'avi' ? MP3.find(x => x <= Math.max(32, sonido))! : sonido || 32) + 'k', ...(sonido < 48 ? ['-ac', '1'] : []), ...(['mp4', 'mov'].includes(t.a) ? ['-movflags', '+faststart'] : [])]];
}
