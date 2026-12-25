import type { Calidad, Medida } from '../formatos';
import type { Encargo } from '../obrero';
import type { Entrada } from '../puente';
import type { Corte } from '../recortar';
import type { Orden } from '../seguir-pdf';

/** Un archivo por convertir. `de` es la extensión real, ya con alias resueltos; `tope`, los bytes de los que no puede pasar (0: da igual); `grafica`, el códec de GRAFICAS o nada */
export interface Trabajo { ent: Entrada; de: string; a: string; calidad: Calidad; tope: number; oficina: boolean; grafica: string; corte: Corte | null; medida: Medida | null; orden: Orden | null; avance: (pct: number | null) => void }
export type Hecho = { nombre: string; datos: Uint8Array };

// Cada hilo arranca de un blob: así funciona igual con el esquema de Electron y dentro del WebView de Android
export async function hilo(guion: string): Promise<Worker> {
  const url = URL.createObjectURL(new Blob([await (await fetch(guion)).text()], { type: 'text/javascript' }));
  const w = new Worker(url);
  URL.revokeObjectURL(url);
  return w;
}
const bajados = new Map<string, Promise<Uint8Array>>();
const wasm = (f: string) => {
  if (!bajados.has(f)) bajados.set(f, fetch(f).then(async r => new Uint8Array(await r.arrayBuffer())));
  return bajados.get(f)!;
};

let obrero: Worker | null = null, soltar: ((e: Error) => void) | null = null;
/** `mide`: ancho × alto si se pidió cambiarlo. `igual`: ya era así de pequeña y va tal cual */
export type Sale = Uint8Array[] & { mide?: string; igual?: boolean };
export async function encargar(e: Encargo): Promise<Sale> {
  const w = obrero ??= await hilo('/obrero.js');
  const binario = e.que === 'fuente' ? new Uint8Array() : await wasm(({ imagen: '/magick.wasm', comprimido: '/7zz.wasm', pdf: '/qpdf.wasm' })[e.que]);
  const otro = e.que === 'pdf' && e.orden.que === 'comprimir' ? await wasm('/magick.wasm') : null;   // para las fotos de dentro
  return new Promise((ok, mal) => {
    soltar = mal;
    w.onmessage = ev => ev.data.error ? mal(Error(ev.data.error)) : ok(Object.assign(ev.data.r, { mide: ev.data.mide, igual: ev.data.igual }));
    w.onerror = () => { pararObrero(); mal(Error('Es demasiado grande o está dañado.')); };
    w.postMessage({ e, wasm: binario, otro });
  });
}
export function pararObrero() {
  obrero?.terminate();
  obrero = null;
  soltar?.(Error('Cancelado'));
}

/** Texto de un archivo sin saber su codificación: UTF-8, UTF-16 con marca o, si no, el Windows de toda la vida */
export function aTexto(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
export const aBytes = (s: string) => new TextEncoder().encode(s);
export const escapar = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export function aBase64(b: Uint8Array): string {
  const p: string[] = [];
  for (let i = 0; i < b.length; i += 8192) p.push(String.fromCharCode(...b.subarray(i, i + 8192)));
  return btoa(p.join(''));
}
export const deBase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
