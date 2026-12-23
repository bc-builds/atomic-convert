// Todo documento pasa por HTML: aquí se lee cualquiera de ellos y sale un documento limpio
import DOMPurify from 'dompurify';
import { strFromU8, unzipSync } from 'fflate';
import mammoth from 'mammoth';
import { marked } from 'marked';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import { aBase64, aTexto, escapar, hilo } from './comun';

const parsear = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const MIMES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const incrustar = (f: Uint8Array | undefined, ruta: string) => {
  const m = MIMES[ruta.split('.').pop()!.toLowerCase()];
  return f && m ? `data:${m};base64,${aBase64(f)}` : '';
};
function abrirZip(b: Uint8Array): Record<string, Uint8Array> {
  try { return unzipSync(b); } catch { throw Error('No he podido abrirlo. Puede que esté dañado.'); }
}

/** Quita guiones y todo lo que se baje de internet. Las imágenes, solo las que van dentro */
export function limpiar(html: string): Document {
  const d = parsear(DOMPurify.sanitize(html, { WHOLE_DOCUMENT: true, FORBID_TAGS: ['form', 'input', 'button', 'video', 'audio', 'link'] }));
  for (const i of d.querySelectorAll('img')) if (!/^data:/.test(i.getAttribute('src') ?? '')) i.replaceWith(i.alt);
  return d;
}

export async function leerDoc(b: Uint8Array, de: string): Promise<Document> {
  if (de === 'html') return limpiar(aTexto(b));
  if (de === 'md') return limpiar(await marked.parse(aTexto(b).replace(/^\uFEFF/, '').replace(/^---\n[\s\S]*?\n---\n/, ''), { gfm: true }));
  if (de === 'txt') return limpiar(aTexto(b).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map(p => `<p>${escapar(p).replace(/\n/g, '<br>')}</p>`).join('\n'));
  if (de === 'docx') {
    try { return limpiar((await mammoth.convertToHtml({ arrayBuffer: b.slice().buffer }, { styleMap: ['u => u', 'strike => s', "p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh"] })).value); } catch (e) {
      console.error(e);
      throw Error('No he podido abrirlo. Puede que esté dañado o tenga contraseña.');
    }
  }
  if (de === 'odt') return limpiar(odt(abrirZip(b)));
  if (de === 'epub') return limpiar(epub(abrirZip(b)));
  if (de === 'pdf') return limpiar(await textoPdf(b));
  throw Error(`No sé leer ${de.toUpperCase()}.`);
}

function odt(z: Record<string, Uint8Array>): string {
  if (!z['content.xml']) throw Error('No parece un ODT.');
  const doc = new DOMParser().parseFromString(strFromU8(z['content.xml']), 'text/xml');
  const at = (e: Element, n: string) => [...e.attributes].find(a => a.localName === n)?.value ?? '';
  const estilos = new Map<string, string[]>(), numeradas = new Set<string>();
  for (const s of doc.getElementsByTagName('style:style')) {
    const p = s.getElementsByTagName('style:text-properties')[0];
    if (p) estilos.set(at(s, 'name'), [at(p, 'font-weight') === 'bold' && 'b', at(p, 'font-style') === 'italic' && 'i',
      !['', 'none'].includes(at(p, 'text-underline-style')) && 'u', !['', 'none'].includes(at(p, 'text-line-through-style')) && 's'].filter(Boolean) as string[]);
  }
  for (const l of doc.getElementsByTagName('text:list-style')) if (l.firstElementChild?.localName === 'list-level-style-number') numeradas.add(at(l, 'name'));
  const vestir = (e: Element, x: string) => (estilos.get(at(e, 'style-name')) ?? []).reduce((t, m) => t && `<${m}>${t}</${m}>`, x);
  const dentro = (e: Node, num = false): string => [...e.childNodes].map(n => nodo(n, num)).join('');
  function nodo(n: Node, num: boolean): string {
    if (n.nodeType === 3) return escapar(n.textContent!);
    if (!(n instanceof Element)) return '';
    switch (n.localName) {
      case 'h': { const k = Math.min(6, +at(n, 'outline-level') || 1); return `<h${k}>${dentro(n)}</h${k}>`; }
      case 'p': return `<p>${vestir(n, dentro(n))}</p>`;
      case 'span': return vestir(n, dentro(n));
      case 'a': return `<a href="${escapar(at(n, 'href'))}">${dentro(n)}</a>`;
      case 's': return ' '.repeat(+at(n, 'c') || 1);
      case 'tab': return '\t';
      case 'line-break': return '<br>';
      case 'list': { const o = at(n, 'style-name') ? numeradas.has(at(n, 'style-name')) : num, t = o ? 'ol' : 'ul'; return `<${t}>${dentro(n, o)}</${t}>`; }
      case 'list-item': return `<li>${dentro(n, num)}</li>`;
      case 'table': return `<table>${dentro(n)}</table>`;
      case 'table-row': return `<tr>${dentro(n)}</tr>`;
      case 'table-cell': return `<td colspan="${+at(n, 'number-columns-spanned') || 1}" rowspan="${+at(n, 'number-rows-spanned') || 1}">${dentro(n)}</td>`;
      case 'image': { const r = at(n, 'href'), d = incrustar(z[r], r); return d && `<img src="${d}">`; }
      case 'annotation': case 'tracked-changes': case 'sequence-decls': case 'note-citation': return '';
      default: return dentro(n, num);
    }
  }
  const cuerpo = doc.getElementsByTagName('office:text')[0];
  if (!cuerpo) throw Error('No parece un documento de texto.');
  return dentro(cuerpo);
}

function epub(z: Record<string, Uint8Array>): string {
  const xml = (r: string) => { if (!z[r]) throw Error('El EPUB está incompleto.'); return new DOMParser().parseFromString(strFromU8(z[r]), 'text/xml'); };
  if (z['META-INF/encryption.xml'] && z['META-INF/rights.xml']) throw Error('El libro está protegido (DRM) y no se puede convertir.');
  const resolver = (base: string, r: string) => decodeURIComponent(new URL(r, 'http://x/' + base).pathname.slice(1));
  const raiz = xml('META-INF/container.xml').querySelector('rootfile')?.getAttribute('full-path') ?? '', opf = xml(raiz);
  const items = new Map([...opf.querySelectorAll('manifest > item')].map(i => [i.id, i]));
  return [...opf.querySelectorAll('spine > itemref')].map(r => {
    const i = items.get(r.getAttribute('idref') ?? '');
    if (!i || i.getAttribute('properties')?.includes('nav')) return '';
    const ruta = resolver(raiz, i.getAttribute('href')!);
    if (!z[ruta]) return '';
    const d = parsear(strFromU8(z[ruta]));
    for (const img of d.querySelectorAll('img, image')) {
      const src = img.getAttribute('src') ?? img.getAttribute('href') ?? img.getAttribute('xlink:href') ?? '', s = resolver(ruta, src);
      const n = d.createElement('img');
      n.src = incrustar(z[s], s);
      (img.localName === 'image' ? img.closest('svg') ?? img : img).replaceWith(n);
    }
    for (const a of d.querySelectorAll('a[href]')) if (!/^(https?|mailto):/.test(a.getAttribute('href')!)) a.replaceWith(...a.childNodes);   // enlaces entre capítulos
    return d.body.innerHTML;
  }).join('\n');
}

let obreroPdf: Promise<Worker> | null = null;
export async function abrirPdf(b: Uint8Array) {
  pdfjs.GlobalWorkerOptions.workerPort = await (obreroPdf ??= hilo('/obrero-pdf.js'));
  const base = new URL('/pdfjs/', location.href).href;
  try {
    return await pdfjs.getDocument({ data: b.slice(), cMapUrl: base + 'cmaps/', standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/', useWorkerFetch: false }).promise;
  } catch (e) { throw Error((e as Error).name === 'PasswordException' ? 'Tiene contraseña: quítasela primero y prueba otra vez.' : 'No he podido abrir el PDF. Puede que esté dañado.'); }
}

/** El texto de un PDF son trozos sueltos en la página: se juntan en líneas, párrafos y títulos por dónde están y lo que miden */
async function textoPdf(b: Uint8Array): Promise<string> {
  const pdf = await abrirPdf(b), lineas: { texto: string; alto: number; y: number; x: number; fin: number; pagina: number }[] = [];
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const p = await pdf.getPage(n);
      let l: (typeof lineas)[number] | null = null;
      for (const i of (await p.getTextContent()).items) {
        if (!('str' in i)) continue;
        const x = i.transform[4], y = i.transform[5], alto = i.height || Math.abs(i.transform[3]);
        if (l && i.str && Math.abs(l.y - y) > alto * .6) { lineas.push(l); l = null; }
        if (i.str) {
          if (!l) l = { texto: '', alto, y, x, fin: x, pagina: n };
          if (l.texto && x - l.fin > alto * .15 && !/\s$/.test(l.texto) && !/^\s/.test(i.str)) l.texto += ' ';
          l.texto += i.str; l.fin = x + i.width; l.alto = Math.max(l.alto, i.str.trim() ? alto : 0);
        }
        if (i.hasEOL && l) { lineas.push(l); l = null; }
      }
      if (l) lineas.push(l);
      p.cleanup();
    }
  } finally { void pdf.loadingTask.destroy(); }
  const buenas = lineas.filter(l => l.texto.trim());
  if (!buenas.length) throw Error('Este PDF es un escaneo: son fotos, sin texto dentro. Puedes sacarlo en JPG o PNG.');
  const letras = new Map<number, number>();
  for (const l of buenas) { const a = Math.round(l.alto * 2) / 2; letras.set(a, (letras.get(a) ?? 0) + l.texto.length); }
  const normal = [...letras].sort((a, c) => c[1] - a[1])[0][0], margen = Math.max(...buenas.map(l => l.fin));
  let html = '', parrafo = '', previa: (typeof buenas)[number] | null = null, etiqueta = 'p';
  const cerrar = () => { if (parrafo) html += `<${etiqueta}>${escapar(parrafo.replace(/\s+/g, ' ').trim())}</${etiqueta}>\n`; parrafo = ''; };
  for (const l of buenas) {
    const e = l.alto > normal * 1.6 ? 'h1' : l.alto > normal * 1.25 ? 'h2' : l.alto > normal * 1.12 ? 'h3' : 'p', punto = /^\s*([•▪◦●‣–-]|\d+[.)])\s/.test(l.texto);
    const salto = previa && previa.pagina === l.pagina ? previa.y - l.y : 0;
    const corta = previa && previa.fin < margen - (margen - previa.x) * .25;   // la línea no llegaba al final: ahí acababa el párrafo
    if (!previa || e !== etiqueta || punto || salto > l.alto * 1.9 || salto < 0 || (e === 'p' && corta)) cerrar();
    etiqueta = e;
    parrafo = /[\p{Ll}]-$/u.test(parrafo) && /^\p{Ll}/u.test(l.texto) ? parrafo.slice(0, -1) + l.texto : parrafo ? parrafo + ' ' + l.texto : l.texto;
    previa = l;
  }
  cerrar();
  return html;
}
