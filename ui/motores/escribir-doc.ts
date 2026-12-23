import * as D from 'docx';
import { strToU8, zipSync } from 'fflate';
import htmlAPdfmake from 'html-to-pdfmake';
import pdfMake from 'pdfmake/build/pdfmake';
import letras from 'pdfmake/build/vfs_fonts';
import Turndown from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { puente } from '../puente';
import { aBytes, deBase64, escapar } from './comun';

const CSS = `body{font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111;background:#fff;max-width:760px;margin:40px auto;padding:0 20px;overflow-wrap:anywhere}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.4em 0 .5em}img{max-width:100%;height:auto}table{border-collapse:collapse;margin:1em 0}th,td{border:1px solid #999;padding:5px 9px;text-align:left;vertical-align:top}
th{background:#eee}td>p,th>p{margin:0}pre{background:#f4f4f4;padding:12px;white-space:pre-wrap}code{font-family:ui-monospace,Consolas,monospace;font-size:.92em}blockquote{margin:1em 0;padding-left:16px;border-left:3px solid #999}`;
const CSS_PDF = '@page{size:A4;margin:18mm}body{max-width:none;margin:0;padding:0;font-size:11pt}thead{display:table-header-group}tr,img{break-inside:avoid}h1,h2,h3{break-after:avoid}';
const CSS_TABLA = '@page{size:A4 landscape}body{max-width:none}@media print{body{font-size:8.5pt}td,th{padding:3px 5px}}';

const pagina = (d: Document, titulo: string, extra = '') => `<!doctype html>\n<html lang="es">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapar(titulo)}</title>\n<style>${CSS}${extra}</style>\n</head>\n<body>\n${d.body.innerHTML}\n</body>\n</html>\n`;

/** `tabla`: viene de una hoja de cálculo, así que va apaisado. `original`: un html con su propio estilo, para respetarlo en el PDF */
export async function escribirDoc(d: Document, a: string, titulo: string, o: { tabla?: boolean; original?: string } = {}): Promise<Uint8Array> {
  titulo = d.title || titulo;
  if (a === 'html') return aBytes(pagina(d, titulo, o.tabla ? CSS_TABLA : ''));
  if (a === 'txt') return aBytes(texto(d.body).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() + '\n');
  if (a === 'md') return aBytes(markdown(d));
  if (a === 'docx') return docx(d);
  if (a === 'epub') return epub(d, titulo);
  if (puente.pdf) return puente.pdf(o.original ?? pagina(d, titulo, CSS_PDF + (o.tabla ? CSS_TABLA : '')), !!o.tabla);
  return pdfMovil(d, !!o.tabla);
}

const BLOQUES = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'FIGURE', 'HR', 'DL', 'NAV', 'ASIDE']);
function texto(n: Node, nivel = 0): string {
  if (n.nodeType === 3) return n.parentElement?.closest('pre') ? n.textContent! : n.textContent!.replace(/\s+/g, ' ');
  if (!(n instanceof Element) || ['STYLE', 'SCRIPT'].includes(n.tagName)) return '';
  if (n.tagName === 'BR') return '\n';
  if (n.tagName === 'HR') return '\n\n----------\n\n';
  if (n.tagName === 'TR') return [...n.children].map(c => texto(c).trim().replace(/\s*\n\s*/g, ' ')).join('\t') + '\n';
  if (n.tagName === 'LI') {
    const o = n.parentElement?.tagName === 'OL' ? `${[...n.parentElement.children].indexOf(n) + 1}. ` : '- ';
    return '\n' + '  '.repeat(nivel) + o + [...n.childNodes].map(x => texto(x, nivel + 1)).join('').trim().replace(/\n{2,}/g, '\n');
  }
  const t = [...n.childNodes].filter(x => !(n.matches('table,tbody,thead,tr,ul,ol') && x.nodeType === 3)).map(x => texto(x, nivel)).join('');
  return BLOQUES.has(n.tagName) ? `\n\n${n.tagName === 'PRE' ? t : t.replace(/^\s*\n|\s+$/g, "")}\n\n` : t;
}

function markdown(d: Document): string {
  // sin fila de cabecera no hay tabla en Markdown: la primera hace de cabecera
  for (const t of d.querySelectorAll('table')) {
    if (!t.querySelector('th')) for (const c of [...(t.rows[0]?.cells ?? [])]) { const h = d.createElement('th'); h.append(...c.childNodes); c.replaceWith(h); }
    for (const p of t.querySelectorAll('td > p, th > p')) p.replaceWith(...p.childNodes, ' ');
  }
  const t = new Turndown({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*' });
  t.use(gfm);
  return t.turndown(d.body) + '\n';
}

// ---- Word ----
interface Estilo { bold?: boolean; italics?: boolean; underline?: object; strike?: boolean; font?: string; superScript?: boolean; subScript?: boolean; color?: string; size?: number }
async function docx(d: Document): Promise<Uint8Array> {
  const TIPOS: Record<string, 'png' | 'jpg' | 'gif' | 'bmp'> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp' };
  const fotos = new Map<Element, D.ImageRun>();
  for (const i of d.querySelectorAll('img')) {
    const [, mime, b64] = /^data:([^;,]+);base64,(.*)$/s.exec(i.getAttribute('src') ?? '') ?? [];
    const v = new Image();
    v.src = i.getAttribute('src') ?? '';
    try { await v.decode(); } catch { continue; }
    let datos = b64 && TIPOS[mime] ? deBase64(b64.replace(/\s/g, '')) : null;
    if (!datos) {   // webp o svg: Word no los quiere
      const c = document.createElement('canvas');
      c.width = v.naturalWidth; c.height = v.naturalHeight;
      c.getContext('2d')!.drawImage(v, 0, 0);
      datos = deBase64(c.toDataURL('image/png').split(',')[1]);
    }
    const w = Math.min(600, +(i.getAttribute('width') ?? 0) || v.naturalWidth), k = Math.min(1, 820 / (w * v.naturalHeight / v.naturalWidth));
    fotos.set(i, new D.ImageRun({ type: TIPOS[mime] ?? 'png', data: datos, transformation: { width: Math.round(w * k), height: Math.round(w * k * v.naturalHeight / v.naturalWidth) } }));
  }
  const numeradas: string[] = [];
  const tramos = (n: Node, e: Estilo = {}): D.ParagraphChild[] => {
    if (n.nodeType === 3) {
      if (n.parentElement?.closest('pre')) return n.textContent!.replace(/\n$/, '').split('\n').map((t, i) => new D.TextRun({ ...e, text: t, break: i ? 1 : 0 }));
      const t = n.textContent!.replace(/\s+/g, ' ');
      return t ? [new D.TextRun({ ...e, text: t })] : [];
    }
    if (!(n instanceof Element)) return [];
    const m: Record<string, Estilo> = { B: { bold: true }, STRONG: { bold: true }, TH: { bold: true }, I: { italics: true }, EM: { italics: true }, U: { underline: {} }, INS: { underline: {} },
      S: { strike: true }, DEL: { strike: true }, CODE: { font: 'Consolas' }, PRE: { font: 'Consolas', size: 19 }, SUP: { superScript: true }, SUB: { subScript: true } };
    if (n.tagName === 'BR') return [new D.TextRun({ break: 1 })];
    if (n.tagName === 'IMG') return fotos.has(n) ? [fotos.get(n)!] : [];
    const x = { ...e, ...m[n.tagName] }, h = n.getAttribute('href');
    if (n.tagName === 'A' && h && /^(https?|mailto):/.test(h)) return [new D.ExternalHyperlink({ link: h, children: [...n.childNodes].flatMap(c => tramos(c, { ...x, color: '0563C1', underline: {} })) })];
    return [...n.childNodes].flatMap(c => tramos(c, x));
  };
  const bloques = (n: Element, p: D.IParagraphOptions = {}, lista = -1): (D.Paragraph | D.Table)[] => {
    const r: (D.Paragraph | D.Table)[] = [];
    let sueltos: Node[] = [];
    const cerrar = () => {
      const t = sueltos.flatMap(x => tramos(x, n.closest('th') ? { bold: true } : {}));
      if (sueltos.some(x => x.textContent!.trim() || (x instanceof Element && (x.matches('img') || x.querySelector('img'))))) r.push(new D.Paragraph({ ...p, children: t }));
      sueltos = [];
    };
    for (const h of n.childNodes) {
      if (!(h instanceof Element) || (!BLOQUES.has(h.tagName) && !h.querySelector('p,div,ul,ol,table,h1,h2,h3,h4,h5,h6,pre'))) { sueltos.push(h); continue; }
      cerrar();
      const nivel = /^H([1-6])$/.exec(h.tagName)?.[1];
      if (nivel) r.push(new D.Paragraph({ heading: `Heading${nivel}` as never, children: tramos(h) }));
      else if (h.tagName === 'P') r.push(new D.Paragraph({ spacing: { after: 160 }, ...p, children: tramos(h) }));
      else if (h.tagName === 'PRE') r.push(new D.Paragraph({ shading: { type: 'clear', fill: 'F4F4F4' }, spacing: { after: 160 }, children: tramos(h) }));
      else if (h.tagName === 'HR') r.push(new D.Paragraph({ border: { bottom: { style: 'single', size: 6, color: '999999', space: 1 } } }));
      else if (h.tagName === 'BLOCKQUOTE') r.push(...bloques(h, { indent: { left: 480 }, border: { left: { style: 'single', size: 18, color: '999999', space: 10 } } }));
      else if (h.tagName === 'UL' || h.tagName === 'OL') {
        const k = Math.min(8, lista + 1), ref = h.tagName === 'OL' ? `n${numeradas.push('') - 1}` : '';
        for (const li of h.children) {
          const puestos = bloques(li, ref ? { numbering: { reference: ref, level: k } } : { bullet: { level: k } }, k);
          r.push(...puestos);
        }
      } else if (h.tagName === 'TABLE') {
        const filas = [...(h as HTMLTableElement).rows].filter(f => f.cells.length);
        if (filas.length) r.push(new D.Table({ width: { size: 100, type: 'pct' }, rows: filas.map((f, i) => new D.TableRow({ tableHeader: !i && !!f.querySelector('th'),
          children: [...f.cells].map(c => {
            const dentro = bloques(c, { spacing: { after: 0 } });
            return new D.TableCell({ columnSpan: c.colSpan, rowSpan: c.rowSpan, margins: { top: 50, bottom: 50, left: 90, right: 90 },
              shading: c.tagName === 'TH' ? { type: 'clear', fill: 'EEEEEE' } : undefined, children: dentro.at(-1) instanceof D.Paragraph ? dentro : [...dentro, new D.Paragraph('')] });
          }) })) }), new D.Paragraph(''));
      } else r.push(...bloques(h, p, lista));
    }
    cerrar();
    return r;
  };
  const cuerpo = bloques(d.body), negro = (size: number) => ({ run: { size, bold: true, color: '111111', font: 'Calibri' }, paragraph: { spacing: { before: 240, after: 120 }, keepNext: true } });
  const f = new D.Document({
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } }, heading1: negro(36), heading2: negro(30), heading3: negro(26), heading4: negro(24), heading5: negro(22), heading6: negro(22) } },
    numbering: { config: numeradas.map((_, i) => ({ reference: `n${i}`, levels: Array.from({ length: 9 }, (_x, l) => ({ level: l, format: 'decimal' as const, text: `%${l + 1}.`, alignment: 'left' as const,
      style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } } })) })) },
    sections: [{ children: cuerpo }],
  });
  return new Uint8Array(await (await D.Packer.toBlob(f)).arrayBuffer());
}

// ---- EPUB ----
function epub(d: Document, titulo: string): Uint8Array {
  const z: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = { mimetype: [strToU8('application/epub+zip'), { level: 0 }] };
  const items: string[] = [];
  d.querySelectorAll('img').forEach((i, n) => {
    const [, mime, b64] = /^data:(image\/([a-z+]+));base64,(.*)$/s.exec(i.src)?.filter((_, k) => k !== 2) ?? [];
    if (!b64) return i.remove();
    const r = `img${n}.${mime.split('/')[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg')}`;
    z['OEBPS/' + r] = deBase64(b64.replace(/\s/g, ''));
    items.push(`<item id="img${n}" href="${r}" media-type="${mime}"/>`);
    i.setAttribute('src', r);
    if (!i.alt) i.alt = '';
  });
  // un capítulo por cada título principal
  const capitulos: { titulo: string; nodos: Node[] }[] = [];
  const raiz = d.body.children.length === 1 && d.body.querySelector(':scope > div, :scope > main, :scope > article') || d.body;
  for (const n of [...raiz.childNodes]) {
    if ((n as Element).tagName === 'H1' || !capitulos.length) capitulos.push({ titulo: (n as Element).tagName === 'H1' ? n.textContent!.trim() : titulo, nodos: [] });
    capitulos.at(-1)!.nodos.push(n);
  }
  if (!capitulos.length) throw Error('El documento está vacío.');
  const x = new XMLSerializer();
  const hoja = (t: string, cuerpo: string) => strToU8(`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${escapar(t)}</title><link rel="stylesheet" href="e.css"/></head><body>${cuerpo}</body></html>`);
  capitulos.forEach((c, i) => {
    z[`OEBPS/c${i}.xhtml`] = hoja(c.titulo, c.nodos.map(n => x.serializeToString(n).replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '')).join('') || '<p></p>');
    items.push(`<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`);
  });
  z['OEBPS/nav.xhtml'] = hoja(titulo, `<nav epub:type="toc"><ol>${capitulos.map((c, i) => `<li><a href="c${i}.xhtml">${escapar(c.titulo || titulo)}</a></li>`).join('')}</ol></nav>`);
  z['OEBPS/e.css'] = strToU8('img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid;padding:.3em}');
  z['META-INF/container.xml'] = strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/libro.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  z['OEBPS/libro.opf'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:${crypto.randomUUID()}</dc:identifier><dc:title>${escapar(titulo)}</dc:title><dc:language>es</dc:language><meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="e.css" media-type="text/css"/>${items.join('')}</manifest><spine>${capitulos.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`);
  return zipSync(z as never);
}

// ---- PDF en el móvil: sin Chrome que imprima, se maqueta aquí ----
async function pdfMovil(d: Document, apaisado: boolean): Promise<Uint8Array> {
  if (/[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(d.body.textContent!))
    throw Error('En el móvil el PDF solo sale bien con alfabeto latino, griego o cirílico. Desde el ordenador sí puedes.');
  const paseo = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);   // Roboto no trae emojis: mejor nada que un cuadrado
  while (paseo.nextNode()) paseo.currentNode.nodeValue = paseo.currentNode.nodeValue!.replace(/[\p{Extended_Pictographic}\u{fe0f}\u{200d}]/gu, '');
  for (const i of d.querySelectorAll('img')) {
    const v = new Image();
    v.src = i.getAttribute('src') ?? '';
    try { await v.decode(); } catch { i.remove(); continue; }
    const c = document.createElement('canvas');
    c.width = v.naturalWidth; c.height = v.naturalHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    i.src = c.toDataURL('image/png');
    const k = Math.min(1, 495 / v.naturalWidth, 700 / v.naturalHeight);
    i.removeAttribute('style');
    i.setAttribute('width', String(Math.round(v.naturalWidth * k))); i.setAttribute('height', String(Math.round(v.naturalHeight * k)));
  }
  pdfMake.addVirtualFileSystem(letras);
  const fino = () => .5, gris = () => '#999999';
  return new Uint8Array(await pdfMake.createPdf({
    pageSize: 'A4', pageOrientation: apaisado ? 'landscape' : 'portrait', pageMargins: apaisado ? 30 : 50, defaultStyle: { fontSize: apaisado ? 8 : 11, lineHeight: 1.25 },
    content: htmlAPdfmake(d.body.innerHTML, { tableAutoSize: false, defaultStyles: { a: { color: '#0563C1' }, h1: { fontSize: 20 }, h2: { fontSize: 16 }, h3: { fontSize: 14 }, h4: { fontSize: 12 }, h5: { fontSize: 11 }, h6: { fontSize: 11 } } }),
    tableLayouts: { limpia: { hLineWidth: fino, vLineWidth: fino, hLineColor: gris, vLineColor: gris } },
  }).getBuffer());
}
