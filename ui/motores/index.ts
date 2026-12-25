import { familia, sinExtension, SOLO_OFICINA } from '../formatos';
import { puente, type Salida } from '../puente';
import { aTexto, encargar, type Hecho, type Trabajo } from './comun';
import { escribirDoc } from './escribir-doc';
import { imagen, lienzo, pdfDeJpgs } from './imagen';
import { abrirPdf, leerDoc, limpiar } from './leer-doc';
import { medios } from './medios';
import { subtitulos } from './subtitulos';
import { tabla } from './tabla';

const TOPE = puente.movil ? 250e6 : 1.5e9;   // lo que no pasa por ffmpeg se carga entero en memoria
async function leer(t: Trabajo) {
  if (t.ent.bytes > TOPE) throw Error(`Es demasiado grande: de este tipo puedo con archivos de hasta ${TOPE >= 1e9 ? '1,5 GB' : '250 MB'}.`);
  const b = await puente.leer(t.ent.id);
  if (!b.length) throw Error('El archivo está vacío.');
  return b;
}
async function guardar(hechos: Hecho[], base: string): Promise<Salida[]> {
  const r: Salida[] = [];
  for (const h of hechos) r.push(await puente.guardar(hechos.length > 1 ? base : '', h.nombre, h.datos));   // si salen varios, en su carpeta
  return r;
}
const numerar = (datos: Uint8Array[], base: string, a: string): Hecho[] =>
  datos.map((d, i) => ({ nombre: datos.length > 1 ? `${base} ${String(i + 1).padStart(String(datos.length).length, '0')}.${a}` : `${base}.${a}`, datos: d }));

/** LibreOffice se traga cualquier cosa como si fuera texto: mejor avisar antes de sacar un documento lleno de basura */
async function comprobarOficina(t: Trabajo) {
  const b = await leer(t), viejo = b[0] === 0xd0 && b[1] === 0xcf, zip = b[0] === 0x50 && b[1] === 0x4b;
  if (['docx', 'xlsx', 'pptx'].includes(t.de) && viejo) throw Error('Tiene contraseña: quítasela primero y prueba otra vez.');
  if (['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'].includes(t.de) ? !zip : ['ppt', 'xls'].includes(t.de) && !viejo) throw Error('No he podido abrirlo. Puede que esté dañado.');
}

export async function convertir(t: Trabajo): Promise<Salida[]> {
  const base = sinExtension(t.ent.nombre), f = familia(t.de), final = `${base}.${t.a}`;
  if (f === 'video' || f === 'audio' || (t.de === 'gif' && ['mp4', 'webm', 'mov'].includes(t.a))) return [await medios(t, final)];
  if (t.oficina && puente.oficina && conOficina(t)) {
    await comprobarOficina(t);
    return guardar([{ nombre: final, datos: await puente.oficina(t.ent.id, t.a) }], base);
  }

  if (f === 'documento' && SOLO_OFICINA.includes(t.de)) {   // .doc y .rtf: LibreOffice los pasa a docx y de ahí sigue como los demás
    return guardar([{ nombre: final, datos: await escribirDoc(await leerDoc(await puente.oficina!(t.ent.id, 'docx'), 'docx'), t.a, base) }], base);
  }
  const b = await leer(t);
  switch (f) {
    case 'imagen': {
      if (t.a === 'pdf') return guardar([{ nombre: final, datos: pdfDeJpgs(await imagen(b, t.de, { a: 'jpg', calidad: 'alta', medida: t.medida })) }], base);
      const r = await imagen(b, t.de, t), s = await guardar(numerar(r, base, t.a), base);
      if (r.mide) s[0].con = r.igual ? `ya medía ${r.mide}, va tal cual` : r.mide;
      return s;
    }
    case 'documento':
      if (t.de === 'pdf' && ['jpg', 'png'].includes(t.a)) return paginas(b, t, base);
      return guardar([{ nombre: final, datos: await escribirDoc(await leerDoc(b, t.de), t.a, base, { original: t.de === 'html' ? aTexto(b) : undefined }) }], base);
    case 'hoja': case 'datos': {
      const r = tabla(b, t.de, t.a, base);
      return guardar('html' in r ? [{ nombre: final, datos: await escribirDoc(limpiar(r.html), t.a, base, { tabla: true }) }] : r, base);
    }
    case 'subtitulo': return guardar([{ nombre: final, datos: subtitulos(b, t.de, t.a) }], base);
    case 'comprimido': case 'fuente': return guardar(numerar(await encargar({ que: f, datos: b, de: t.de, a: t.a }), base, t.a), base);
  }
  throw Error('No sé hacer esa conversión.');
}
/** Con LibreOffice instalado, los documentos de oficina a PDF salen calcados al original */
const conOficina = (t: Trabajo) => (t.a === 'pdf' && ['docx', 'odt', 'doc', 'rtf', 'pptx', 'ppt', 'odp', 'xlsx', 'xls', 'ods'].includes(t.de))
  || ['odt', 'rtf', 'odp', 'pptx'].includes(t.a) || (t.a === 'docx' && ['doc', 'rtf', 'odt'].includes(t.de));

async function paginas(b: Uint8Array, t: Trabajo, base: string): Promise<Salida[]> {
  const pdf = await abrirPdf(b), r: Salida[] = [], n = pdf.numPages;
  try {
    for (let i = 1; i <= n; i++) {   // de una en una, que un PDF largo no cabe entero en memoria
      const p = await pdf.getPage(i), natural = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: Math.min(200 / 72, 5000 / Math.max(natural.width, natural.height)) });
      const c = document.createElement('canvas');
      c.width = Math.ceil(v.width); c.height = Math.ceil(v.height);
      await p.render({ canvas: c, viewport: v, background: '#ffffff' }).promise;
      const datos = await lienzo(c, t.a === 'png' ? 'image/png' : 'image/jpeg', { alta: .92, media: .8, ligera: .6 }[t.calidad]);
      r.push(await puente.guardar(n > 1 ? base : '', n > 1 ? `${base} ${String(i).padStart(String(n).length, '0')}.${t.a}` : `${base}.${t.a}`, datos));
      c.width = 0;
      p.cleanup();
      t.avance(i / n * 100);
    }
  } finally { void pdf.loadingTask.destroy(); }
  return r;
}

/** Lo que se le hace a un PDF sin que deje de serlo */
export async function seguirPdf(ts: Trabajo[]): Promise<Salida[]> {
  const orden = ts[0].orden!, base = sinExtension(ts[0].ent.nombre), datos: Uint8Array[] = [];
  if (ts.reduce((s, t) => s + t.ent.bytes, 0) > TOPE) throw Error(`Entre todos son demasiado grandes: puedo con ${TOPE >= 1e9 ? '1,5 GB' : '250 MB'}.`);
  for (const t of ts) datos.push(await leer(t));
  const r = await encargar({ que: 'pdf', datos, nombres: ts.map(t => t.ent.nombre), orden });
  if (orden.que === 'paginas' && orden.modo === 'sueltas') return guardar(numerar(r, base, 'pdf'), base);
  const nombre = { juntar: `${base} y ${ts.length - 1} más`, paginas: orden.que !== 'paginas' ? '' : `${base} ${orden.modo === 'quitar' ? 'sin ' : ''}páginas ${orden.paginas.slice(0, 40)}`, comprimir: base, cerrar: `${base} con contraseña`, abrir: `${base} sin contraseña` }[orden.que];
  return guardar([{ nombre: nombre + '.pdf', datos: r[0] }], base);
}

/** Varias imágenes en un solo PDF, en orden */
export async function juntar(ts: Trabajo[], nombre: string): Promise<Salida[]> {
  const jpgs: Uint8Array[] = [];
  for (const [i, t] of ts.entries()) {
    jpgs.push(...await imagen(await leer(t), t.de, { a: 'jpg', calidad: 'alta', medida: t.medida }));
    ts[0].avance((i + 1) / ts.length * 100);
  }
  return guardar([{ nombre: nombre + '.pdf', datos: pdfDeJpgs(jpgs) }], nombre);
}
