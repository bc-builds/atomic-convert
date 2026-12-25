import { olfatear, type Medida } from '../formatos';
import { aTexto, encargar, type Sale, type Trabajo } from './comun';

/** Un SVG lo dibuja el navegador, que lo entiende mejor que nadie */
async function dibujarSvg(datos: Uint8Array, m: Medida | null): Promise<Uint8Array> {
  const doc = new DOMParser().parseFromString(aTexto(datos), 'image/svg+xml'), svg = doc.documentElement;
  if (doc.querySelector('parsererror') || svg.localName !== 'svg') throw Error('El SVG está dañado.');
  const caja = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number), num = (n: string) => { const x = svg.getAttribute(n); return x && !x.endsWith('%') ? parseFloat(x) : 0; };
  let w = num('width') || caja?.[2] || 512, h = num('height') || caja?.[3] || 512;
  if (!caja) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  // los iconos pequeños salen grandes, que es vectorial. Y si se pide una medida, a esa
  const quiere = m && m.que !== 'pct' ? m.n / (m.que === 'ancho' ? w : Math.max(w, h)) : Math.max(1, 1024 / Math.max(w, h));
  const k = Math.min(quiere, 8192 / Math.max(w, h));
  w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
  svg.setAttribute('width', String(w)); svg.setAttribute('height', String(h));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d')!.drawImage(img, 0, 0, w, h);
    return await lienzo(c, 'image/png');
  } catch { throw Error('No he podido dibujar el SVG.'); } finally { URL.revokeObjectURL(url); }
}
export const lienzo = (c: HTMLCanvasElement, tipo: string, q?: number) => new Promise<Uint8Array>((ok, mal) =>
  c.toBlob(async b => b ? ok(new Uint8Array(await b.arrayBuffer())) : mal(Error('No cabe en memoria.')), tipo, q));

const SEGUROS = ['png', 'jpg', 'gif', 'webp', 'heic', 'avif', 'bmp', 'psd'];
export async function imagen(datos: Uint8Array, de: string, t: Pick<Trabajo, 'a' | 'calidad' | 'medida'> & { tope?: number }): Promise<Sale> {
  if (de === 'svg') { datos = await dibujarSvg(datos, t.medida); de = 'png'; }
  else if (SEGUROS.includes(de) || de === 'tiff') de = olfatear(datos) ?? de;
  try { return await encargar({ que: 'imagen', datos, de, a: t.a, calidad: t.calidad, tope: t.tope ?? 0, medida: t.medida }); } catch (e) {
    const m = (e as Error).message;
    if (m === 'Cancelado' || /^(La imagen|Es demasiado|No he conseguido)/.test(m)) throw e;
    throw Error(/memory|resource limit|cache/i.test(m) ? 'La imagen es demasiado grande.' : 'No he podido leer la imagen. Puede que esté dañada.');
  }
}

/** PDF con una imagen por página, del tamaño de un A4 por el lado largo. Son JPG metidos tal cual */
export function pdfDeJpgs(jpgs: Uint8Array[]): Uint8Array {
  const trozos: Uint8Array[] = [], sitios: number[] = [];
  let largo = 0;
  const poner = (x: string | Uint8Array) => { const b = typeof x === 'string' ? Uint8Array.from(x, c => c.charCodeAt(0)) : x; trozos.push(b); largo += b.length; };
  const objeto = (n: number, ...x: (string | Uint8Array)[]) => { sitios[n] = largo; poner(`${n} 0 obj\n`); x.forEach(poner); poner('\nendobj\n'); };
  poner('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  objeto(1, '<</Type/Catalog/Pages 2 0 R>>');
  objeto(2, `<</Type/Pages/Count ${jpgs.length}/Kids[${jpgs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  jpgs.forEach((j, i) => {
    const m = medidas(j), k = 841.89 / Math.max(m.w, m.h), w = (m.w * k).toFixed(2), h = (m.h * k).toFixed(2), n = 3 + i * 3, pinta = `q ${w} 0 0 ${h} 0 0 cm /I Do Q`;
    objeto(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Contents ${n + 1} 0 R/Resources<</XObject<</I ${n + 2} 0 R>>>>>>`);
    objeto(n + 1, `<</Length ${pinta.length}>>stream\n${pinta}\nendstream`);
    objeto(n + 2, `<</Type/XObject/Subtype/Image/Width ${m.w}/Height ${m.h}/ColorSpace/${m.canales === 1 ? 'DeviceGray' : 'DeviceRGB'}/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>stream\n`, j, '\nendstream');
  });
  const xref = largo, n = 3 + jpgs.length * 3;
  poner(`xref\n0 ${n}\n0000000000 65535 f \n${sitios.slice(1).map(s => String(s).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${n}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`);
  const r = new Uint8Array(largo);
  let p = 0;
  for (const t of trozos) { r.set(t, p); p += t.length; }
  return r;
}
function medidas(j: Uint8Array) {
  const v = new DataView(j.buffer, j.byteOffset);
  for (let p = 2; p < j.length - 9;) {
    const m = j[p + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: v.getUint16(p + 5), w: v.getUint16(p + 7), canales: j[p + 9] };
    p += 2 + v.getUint16(p + 2);
  }
  throw Error('No he podido montar el PDF.');
}
