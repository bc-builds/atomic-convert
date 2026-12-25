import 'core-js/actual';   // los WebView de Android sin actualizar no traen lo más nuevo de JavaScript
// Lo pesado (imágenes, comprimidos, fuentes) va en un hilo aparte para que la pantalla no se congele
import { AlphaAction, ColorSpace, ColorType, ImageMagick, initializeImageMagick, MagickColor, MagickFormat, MagickGeometry, MagickReadSettings, type IMagickImage } from '@imagemagick/magick-wasm';
import SevenZip from '7z-wasm';
import { unzlibSync, zlibSync } from 'fflate';
import { pdf, type Rehacer } from './obrero-qpdf';
import type { Orden } from './seguir-pdf';
import type { Sale } from './motores/comun';
import type { Calidad, Medida } from './formatos';

export type Encargo =
  | { que: 'imagen'; datos: Uint8Array; de: string; a: string; calidad: Calidad; tope: number; medida: Medida | null }
  | { que: 'comprimido'; datos: Uint8Array; de: string; a: string }
  | { que: 'pdf'; datos: Uint8Array[]; nombres: string[]; orden: Orden }
  | { que: 'fuente'; datos: Uint8Array; de: string; a: string };

const CALIDAD: Record<string, Record<Calidad, number>> = {
  jpg: { alta: 92, media: 80, ligera: 60 }, webp: { alta: 90, media: 78, ligera: 55 },
  avif: { alta: 75, media: 58, ligera: 40 }, jxl: { alta: 90, media: 75, ligera: 50 },
};
const formato = (e: string) => (({ jpg: 'JPEG', tiff: 'TIFF' })[e] ?? e.toUpperCase()) as MagickFormat;

let magick: Promise<void> | null = null;
async function imagen(e: Extract<Encargo, { que: 'imagen' }>, wasm: Uint8Array): Promise<Sale> {
  await (magick ??= initializeImageMagick(wasm));
  const leer = new MagickReadSettings({ format: formato(e.de) });
  return ImageMagick.readCollection(e.datos, leer, col => {
    if (!col.length) throw Error('La imagen está vacía.');
    const animada = col.length > 1 && ['gif', 'webp'].includes(e.de) && ['gif', 'webp'].includes(e.a);
    if (animada) col.coalesce();
    let cuadros: IMagickImage[] = [...col];
    if (e.de === 'ico') cuadros = [cuadros.reduce((m, x) => x.width > m.width ? x : m)];
    else if (e.de !== 'tiff' && !animada) cuadros = [cuadros[0]];   // el tiff puede ser un escaneo de varias páginas
    const encogidos = cuadros.filter(c => { c.autoOrient(); return encoger(c, e.medida); }).length, extra = e.medida ? { mide: `${cuadros[0].width}\u00a0×\u00a0${cuadros[0].height}` } : {};
    if (e.medida && !encogidos && e.de === e.a && e.calidad === 'alta' && (!e.tope || e.datos.length <= e.tope)) return Object.assign([e.datos], extra, { igual: true });   // rehacerla solo la estropearía
    for (const c of cuadros) preparar(c, e);
    if (animada && e.a === 'gif') col.optimizePlus();
    if (animada) return Object.assign([ajustar(e, cuadros, () => col.write(formato(e.a), d => d.slice()))], extra);
    return Object.assign(cuadros.map(c => ajustar(e, [c], () => c.write(formato(e.a), d => d.slice()))), extra);
  });
}
function encoger(c: IMagickImage, m: Medida | null): boolean {
  const { width: w, height: h } = c, k = !m ? 1 : m.que === 'pct' ? m.n / 100 : m.n / (m.que === 'ancho' ? w : Math.max(w, h));
  if (k >= 1) return false;
  const g = new MagickGeometry(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  g.ignoreAspectRatio = true;   // las cuentas ya están hechas: que no baile un píxel
  c.resize(g);
  return true;
}
/** La mejor calidad que no pase del tope. Si ni bajándola cabe, encoge la imagen */
function ajustar(e: { a: string; tope: number }, cuadros: IMagickImage[], escribir: () => Uint8Array): Uint8Array {
  let mejor = escribir();
  if (!e.tope || mejor.length <= e.tope) return mejor;
  const primera = mejor.length;
  const con = (q: number) => { for (const c of cuadros) c.quality = q; return escribir(); };
  const suelo = Math.round(CALIDAD[e.a].ligera * .75);
  for (let i = 0; (mejor = con(suelo)).length > e.tope; i++) {
    const k = Math.min(.9, Math.sqrt(e.tope / mejor.length) * .97), { width, height } = cuadros[0];
    if (i > 7 || Math.min(width, height) * k < 16) throw Error('No he conseguido que ocupe tan poco. Prueba con un poco más.');
    for (const c of cuadros) c.resize(Math.round(width * k), Math.round(height * k));
  }
  // entre lo que cabe y lo que no, se apunta a ojo por tamaño: un AVIF grande tarda segundos en cada intento
  let bajo = suelo, alto = CALIDAD[e.a].alta, pasa = Math.log(primera);
  for (let i = 0; i < 5 && alto - bajo > 2 && mejor.length < e.tope * .88; i++) {
    const cabe = Math.log(mejor.length), q = Math.round(bajo + (alto - bajo) * Math.min(.85, Math.max(.15, (Math.log(e.tope * .95) - cabe) / (pasa - cabe)))), r = con(q);
    if (r.length <= e.tope) { mejor = r; bajo = q; } else { pasa = Math.log(r.length); alto = q; }
  }
  return mejor;
}
function preparar(c: IMagickImage, e: { a: string; calidad: Calidad }) {
  if (c.colorSpace === ColorSpace.CMYK) c.colorSpace = ColorSpace.sRGB;
  if (['jpg', 'bmp'].includes(e.a) && c.hasAlpha) {   // sin transparencia: sobre blanco, no sobre negro
    c.backgroundColor = new MagickColor('#ffffff');
    c.alpha(AlphaAction.Remove);
  }
  if (e.a === 'ico' && Math.max(c.width, c.height) > 256) c.resize(256, 256);
  if (CALIDAD[e.a]) c.quality = CALIDAD[e.a][e.calidad];
  if (e.a === 'avif') c.settings.setDefine(MagickFormat.Heic, 'speed', '7');
}

/** Una foto de dentro de un PDF. Tiene que seguir teniendo los mismos canales, que el PDF los lleva apuntados */
const canales = (j: Uint8Array) => {
  for (let p = 2; p < j.length - 9; p += 2 + (j[p + 2] << 8 | j[p + 3])) if (j[p + 1] >= 0xc0 && j[p + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(j[p + 1])) return j[p + 9];
  return 0;
};
const rehacerCon = (wasm: Uint8Array): Rehacer => async (jpg, largo, calidad) => {
  const n = canales(jpg);
  if (jpg.length < 4096 || (n !== 1 && n !== 3)) return null;   // las de imprenta (CMYK) no se tocan
  await (magick ??= initializeImageMagick(wasm));
  try {
    return ImageMagick.read(jpg, MagickFormat.Jpeg, c => {
      const k = Math.min(1, largo / Math.max(c.width, c.height));
      if (k < 1) c.resize(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k)));
      c.quality = Math.min(calidad, c.quality || 100);
      c.colorType = n === 1 ? ColorType.Grayscale : ColorType.TrueColor;
      const datos = c.write(MagickFormat.Jpeg, d => d.slice());
      return datos.length < jpg.length * .9 && canales(datos) === n ? { datos, w: c.width, h: c.height } : null;
    });
  } catch { return null; }   // la que no se entienda se queda como está
};

async function comprimido(e: Extract<Encargo, { que: 'comprimido' }>, wasm: Uint8Array): Promise<Uint8Array[]> {
  let dicho = '';
  const z = await SevenZip({ wasmBinary: wasm.slice().buffer, print: (s: string) => { dicho += s + '\n'; }, printErr: (s: string) => { dicho += s + '\n'; } } as never);
  const correr = (...args: string[]) => {
    dicho = '';
    let fallo: unknown = null;
    try { z.callMain(args); } catch (x) { fallo = x; }
    if (/password/i.test(dicho)) throw Error('Tiene contraseña: ábrelo primero con ella y vuelve a comprimirlo.');
    if (fallo || !/Everything is Ok/.test(dicho)) throw Error('No he podido abrirlo. Puede que esté dañado o que falten partes.');
  };
  const entrada = '/entrada.' + e.de.replace('tar.', 't').replace('tbz2', 'tbz2');
  z.FS.writeFile(entrada, e.datos);
  z.FS.mkdir('/dentro');
  correr('x', entrada, '-o/dentro', '-y', '-pX');
  z.FS.unlink(entrada);
  if (e.de.startsWith('tar.')) {   // primero sale el .tar, y de ahí lo de dentro
    const tar = z.FS.readdir('/dentro').find(x => !/^\.\.?$/.test(x));
    z.FS.rename('/dentro/' + tar, '/medio.tar');
    correr('x', '/medio.tar', '-o/dentro', '-y');
    z.FS.unlink('/medio.tar');
  }
  z.FS.chdir('/dentro');
  if (!z.FS.readdir('.').some(x => !/^\.\.?$/.test(x))) throw Error('Está vacío.');
  if (e.a === 'tar.gz') {
    correr('a', '/sale.tar', '.');
    correr('a', '-tgzip', '/sale.fin', '/sale.tar');
  } else correr('a', '-t' + e.a, '/sale.fin', '.');
  return [z.FS.readFile('/sale.fin') as Uint8Array];
}

// ---- fuentes: woff y woff2 son el mismo ttf/otf por dentro, así que no se pierde nada ----
async function fuente(e: Extract<Encargo, { que: 'fuente' }>): Promise<Uint8Array[]> {
  const { compress, decompress } = await import('woff2-encoder');
  const sfnt = e.de === 'woff2' ? new Uint8Array(await decompress(e.datos)) : e.de === 'woff' ? deWoff(e.datos) : e.datos;
  const otf = new DataView(sfnt.buffer, sfnt.byteOffset).getUint32(0) === 0x4f54544f;
  if (e.a === 'ttf' && otf) throw Error('Por dentro es una OTF, y pasarla a TTF estropearía las letras.');
  return [e.a === 'woff2' ? new Uint8Array(await compress(sfnt)) : e.a === 'woff' ? aWoff(sfnt) : sfnt];
}
const redondo = (n: number) => (n + 3) & ~3;
function aWoff(s: Uint8Array): Uint8Array {
  const v = new DataView(s.buffer, s.byteOffset), n = v.getUint16(4);
  const tablas = Array.from({ length: n }, (_, i) => {
    const p = 12 + i * 16, largo = v.getUint32(p + 12), crudo = s.subarray(v.getUint32(p + 8), v.getUint32(p + 8) + largo), z = zlibSync(crudo, { level: 9 });
    return { etiqueta: v.getUint32(p), suma: v.getUint32(p + 4), largo, datos: z.length < largo ? z : crudo };
  });
  const total = 44 + n * 20 + tablas.reduce((t, x) => t + redondo(x.datos.length), 0);
  const r = new Uint8Array(total), w = new DataView(r.buffer);
  [0x774f4646, v.getUint32(0), total].forEach((x, i) => w.setUint32(i * 4, x));
  w.setUint16(12, n);
  w.setUint32(16, 12 + n * 16 + tablas.reduce((t, x) => t + redondo(x.largo), 0));
  w.setUint16(20, 1);
  let donde = 44 + n * 20;
  tablas.forEach((x, i) => {
    [x.etiqueta, donde, x.datos.length, x.largo, x.suma].forEach((y, j) => w.setUint32(44 + i * 20 + j * 4, y));
    r.set(x.datos, donde);
    donde += redondo(x.datos.length);
  });
  return r;
}
function deWoff(s: Uint8Array): Uint8Array {
  const v = new DataView(s.buffer, s.byteOffset);
  if (v.getUint32(0) !== 0x774f4646) throw Error('No es una fuente WOFF.');
  const n = v.getUint16(12), r = new Uint8Array(v.getUint32(16)), w = new DataView(r.buffer);
  w.setUint32(0, v.getUint32(4));
  w.setUint16(4, n);
  const p2 = Math.floor(Math.log2(n));
  [16 * 2 ** p2, p2, n * 16 - 16 * 2 ** p2].forEach((x, i) => w.setUint16(6 + i * 2, x));
  let donde = 12 + n * 16;
  for (let i = 0; i < n; i++) {
    const p = 44 + i * 20, [etiqueta, inicio, comp, largo, suma] = [0, 4, 8, 12, 16].map(o => v.getUint32(p + o));
    const trozo = s.subarray(inicio, inicio + comp);
    r.set(comp < largo ? unzlibSync(trozo) : trozo, donde);
    [etiqueta, suma, donde, largo].forEach((x, j) => w.setUint32(12 + i * 16 + j * 4, x));
    donde += redondo(largo);
  }
  return r;
}

self.onmessage = async (ev: MessageEvent<{ e: Encargo; wasm: Uint8Array; otro: Uint8Array | null }>) => {
  const { e, wasm, otro } = ev.data;
  try {
    const r: Sale = await (e.que === 'imagen' ? imagen(e, wasm) : e.que === 'comprimido' ? comprimido(e, wasm) : e.que === 'pdf' ? pdf(e.datos, e.nombres, e.orden, wasm, rehacerCon(otro!)) : fuente(e));
    (self as unknown as Worker).postMessage({ r: [...r], mide: r.mide, igual: r.igual }, r.map(x => x.buffer as ArrayBuffer));
  } catch (x) {
    console.error(x);
    self.postMessage({ error: x instanceof Error ? x.message : String(x) });
  }
};
self.addEventListener('unhandledrejection', ev => { console.error(ev.reason); self.postMessage({ error: 'Algo ha fallado.' }); });   // que un fallo suelto no deje la cola esperando
