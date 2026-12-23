import * as XLSX from '@e965/xlsx';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import * as YAML from 'js-yaml';
import { aBytes, aTexto, escapar, type Hecho } from './comun';

type Fila = Record<string, unknown>;
/** El CSV entra como texto y solo pasa a número lo que lo es sin dudas: 00123 o un teléfono con + se quedan como están */
function leerCsv(b: Uint8Array, de: string): XLSX.WorkBook {
  const texto = aTexto(b).replace(/^\uFEFF/, ''), linea = texto.split('\n', 1)[0];
  const sep = de === 'tsv' ? '\t' : [';', ',', '\t', '|'].reduce((m, s) => linea.split(s).length > linea.split(m).length ? s : m);
  const libro = XLSX.read(texto, { type: 'string', raw: true, FS: sep });
  const hoja = libro.Sheets[libro.SheetNames[0]];
  for (const k of Object.keys(hoja)) {
    if (k[0] === '!') continue;
    const c = hoja[k] as XLSX.CellObject, s = String(c.v ?? '').trim();
    const n = sep === ';' && /^-?\d+,\d+$/.test(s) ? s.replace(',', '.') : s;
    if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(n) && n.replace(/\D/g, '').length <= 15) { c.t = 'n'; c.v = Number(n); delete c.w; }
  }
  return libro;
}
const filas = (h: XLSX.WorkSheet) => XLSX.utils.sheet_to_json<Fila>(h, { defval: null, raw: true, UTC: true });
const plano = (v: unknown) => v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v;

/** La tabla que haya dentro de unos datos: una lista de objetos, sola o colgando de algo */
function buscarTabla(d: unknown): Fila[] | null {
  if (Array.isArray(d)) return d.length && d.every(x => x && typeof x === 'object' && !Array.isArray(x)) ? d as Fila[] : d.length ? d.map(valor => ({ valor })) : null;
  if (d && typeof d === 'object') for (const v of Object.values(d)) { const t = v && typeof v === 'object' ? buscarTabla(v) : null; if (t) return t; }
  return null;
}
function leerDatos(b: Uint8Array, de: string): unknown {
  const s = aTexto(b).replace(/^\uFEFF/, '');
  try {
    if (de === 'json') return JSON.parse(s);
    if (de === 'yaml') { const d: unknown[] = []; YAML.loadAll(s, x => { d.push(x); }); return d.length === 1 ? d[0] : d; }
    const x = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: true, numberParseOptions: { leadingZeros: false, hex: false }, ignoreDeclaration: true }).parse(s, true);
    return x;
  } catch (e) { throw Error(`El ${de.toUpperCase()} tiene un error: ${(e as Error).message.split('\n')[0]}`); }
}
function escribirDatos(d: unknown, a: string): Uint8Array {
  if (a === 'json') return aBytes(JSON.stringify(d, null, 2));
  if (a === 'yaml') return aBytes(YAML.dump(JSON.parse(JSON.stringify(d))));
  const limpio = JSON.parse(JSON.stringify(d), (_, v) => {   // las claves con espacios o que empiezan por número no valen como etiqueta
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [/^(@?[\p{L}_][\p{L}\p{N}_.:-]*|#text)$/u.test(k) ? k : '_' + k.replace(/[^\p{L}\p{N}_.-]/gu, '_'), x]));
  });
  const uno = limpio && typeof limpio === 'object' && !Array.isArray(limpio) && Object.keys(limpio).length === 1 && !Array.isArray(Object.values(limpio)[0]);
  const x = new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: '@', format: true, suppressEmptyNode: true });
  return aBytes('<?xml version="1.0" encoding="UTF-8"?>\n' + x.build(uno ? limpio : { datos: Array.isArray(limpio) ? { fila: limpio } : limpio }));
}

/** Convierte hojas y datos. Para pdf devuelve html y quien llama lo imprime */
export function tabla(b: Uint8Array, de: string, a: string, nombre: string): Hecho[] | { html: string } {
  let libro: XLSX.WorkBook;
  if (['json', 'yaml', 'xml'].includes(de)) {
    const d = leerDatos(b, de);
    if (['json', 'yaml', 'xml'].includes(a)) return [{ nombre: `${nombre}.${a}`, datos: escribirDatos(d, a) }];
    const t = buscarTabla(d);
    if (!t) throw Error('Dentro no hay ninguna lista que se pueda poner en una tabla.');
    libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet(t.map(f => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, plano(v)])))), 'Datos');
  } else if (de === 'csv' || de === 'tsv') libro = leerCsv(b, de);
  else {
    try { libro = XLSX.read(b, { type: 'array', cellDates: true, UTC: true }); } catch (e) {
      throw Error(/password|encrypt/i.test(String(e)) ? 'Tiene contraseña: quítasela primero y prueba otra vez.' : 'No he podido abrir la hoja. Puede que esté dañada.');
    }
  }
  const hojas = libro.SheetNames.map(n => ({ n, h: libro.Sheets[n] })).filter(x => x.h['!ref']);
  if (!hojas.length) throw Error('La hoja está vacía.');
  if (a === 'xlsx' || a === 'ods') return [{ nombre: `${nombre}.${a}`, datos: new Uint8Array(XLSX.write(libro, { type: 'array', bookType: a, compression: true })) }];
  if (a === 'csv' || a === 'tsv') return hojas.map(({ n, h }) => ({ nombre: hojas.length > 1 ? `${nombre} - ${n}.${a}` : `${nombre}.${a}`,
    // con marca para que Excel acierte con los acentos
    datos: aBytes('\uFEFF' + XLSX.utils.sheet_to_csv(h, { FS: a === 'tsv' ? '\t' : ',', dateNF: 'yyyy-mm-dd' })) }));
  if (a === 'html' || a === 'pdf') {
    const html = hojas.map(({ n, h }) => {
      const f = XLSX.utils.sheet_to_json<unknown[]>(h, { header: 1, raw: false, defval: '', dateNF: 'dd/mm/yyyy' });
      const ancho = Math.max(...f.map(x => x.length));
      const tr = (x: unknown[], c: string) => `<tr>${Array.from({ length: ancho }, (_, i) => `<${c}>${escapar(String(x[i] ?? ''))}</${c}>`).join('')}</tr>`;
      return `${hojas.length > 1 ? `<h2>${escapar(n)}</h2>` : ''}<table><thead>${tr(f[0], 'th')}</thead><tbody>${f.slice(1).map(x => tr(x, 'td')).join('')}</tbody></table>`;
    }).join('\n');
    return { html };
  }
  const datos = hojas.length === 1 ? filas(hojas[0].h) : Object.fromEntries(hojas.map(({ n, h }) => [n, filas(h)]));
  return [{ nombre: `${nombre}.${a}`, datos: escribirDatos(datos, a) }];
}
