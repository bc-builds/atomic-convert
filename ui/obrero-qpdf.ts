// qpdf, dentro del hilo de lo pesado
import crear from '@neslinesli93/qpdf-wasm';
import type { Calidad } from './formatos';
import { tramos, type Orden } from './seguir-pdf';

/** Lo que ocupan las fotos: puntos por pulgada si llenaran la página, y calidad del JPG */
const FOTOS: Record<Calidad, [ppp: number, calidad: number]> = { alta: [220, 85], media: [150, 72], ligera: [100, 50] };
/** Vuelve a hacer un JPG con `largo` píxeles como mucho. null si no conviene */
export type Rehacer = (jpg: Uint8Array, largo: number, calidad: number) => Promise<{ datos: Uint8Array; w: number; h: number } | null>;
interface Objeto { value?: { '/Type'?: string; '/MediaBox'?: number[] }; stream?: { datafile: string; dict: Record<string, unknown> } }

export async function pdf(entradas: Uint8Array[], nombres: string[], o: Orden, wasm: Uint8Array, rehacer: Rehacer): Promise<Uint8Array[]> {
  let dicho = '', quejas = '';
  // este no admite el .wasm ya leído, así que se lo sirve un blob; y solo sabe hablar por la consola, que se le cambia mientras arranca
  const sitio = URL.createObjectURL(new Blob([wasm as BlobPart], { type: 'application/wasm' })), { log, error } = console;
  console.log = (s: string) => { dicho += s + '\n'; };
  console.error = (s: string) => { quejas += s + '\n'; };
  let arranca;
  try { arranca = crear({ locateFile: () => sitio, noInitialRun: true } as never); } finally { Object.assign(console, { log, error }); }
  const q = await arranca as unknown as
    { FS: { writeFile(n: string, d: Uint8Array | string): void; readFile(n: string): Uint8Array; unlink(n: string): void; readdir(n: string): string[] }; callMain(a: string[]): number };
  URL.revokeObjectURL(sitio);
  /** `cual`: de qué archivo es la culpa si falla */
  const correr = (cual: number, ...a: string[]): string => {
    dicho = quejas = '';
    let c: unknown;
    try { c = q.callMain(a); } catch (e) { c = (e as { status?: number }).status ?? e; }
    if (c === 0 || c === 3) return dicho;   // 3: tenía algo roto, pero lo ha arreglado
    const quien = entradas.length > 1 ? nombres[cual] + ': ' : '';
    if (/invalid password/.test(quejas)) throw Error(o.que === 'abrir' ? (o.clave ? 'Esa no es la contraseña. Vuelve a soltar el PDF y prueba con otra.' : 'Necesita contraseña. Vuelve a soltar el PDF y escríbela.')
      : quien + (quien ? 'tiene' : 'Tiene') + ' contraseña: quítasela primero y prueba otra vez.');
    if (/memory|abort/i.test(String(c))) throw Error('Es demasiado grande.');
    console.error(quejas.replace(/password=\S*/g, ''), typeof c === 'number' ? c : 'excepción');
    throw Error(quien + (quien ? 'no' : 'No') + ' he podido abrirlo. Puede que esté dañado.');
  };
  const sale = () => { const r = q.FS.readFile('/sale.pdf'); q.FS.unlink('/sale.pdf'); return r; };
  entradas.forEach((d, i) => q.FS.writeFile(`/${i}.pdf`, d));

  switch (o.que) {
    case 'juntar':
      entradas.forEach((_, i) => correr(i, '--show-npages', `/${i}.pdf`));   // así se sabe cuál es el que falla
      correr(0, '--empty', '--pages', ...entradas.flatMap((_, i) => [`/${i}.pdf`, '1-z']), '--', '/sale.pdf');
      return [sale()];
    case 'paginas': {
      const total = parseInt(correr(0, '--show-npages', '/0.pdf')), pedidas = tramos(o.paginas)!;
      if (pedidas.some(([d, h]) => d > total || (h > total && h !== Infinity))) throw Error(total === 1 ? 'Solo tiene 1 página.' : `Solo tiene ${total} páginas.`);
      let van = pedidas.flatMap(([d, h]) => Array.from({ length: Math.min(h, total) - d + 1 }, (_, i) => d + i));
      if (o.modo === 'quitar') { const fuera = new Set(van); van = Array.from({ length: total }, (_, i) => i + 1).filter(n => !fuera.has(n)); }
      if (!van.length && o.modo === 'quitar') throw Error('Así no quedaría ninguna página.');
      if (!van.length) van = Array.from({ length: total }, (_, i) => i + 1);
      // siempre a un PDF en blanco: si se partiera del original, dentro quedarían el índice y restos de las páginas quitadas
      correr(0, '--empty', '--pages', '/0.pdf', van.join(), '--', '/sale.pdf');
      if (o.modo !== 'sueltas') return [sale()];
      q.FS.unlink('/0.pdf');
      correr(0, '/sale.pdf', '--split-pages', '/hoja-%d.pdf');
      return q.FS.readdir('/').filter(x => x.startsWith('hoja-')).sort().map(x => q.FS.readFile('/' + x));   // los numera con ceros delante
    }
    case 'cerrar':
      correr(0, '--encrypt', o.clave, o.clave, '256', '--', '/0.pdf', '/sale.pdf');
      return [sale()];
    case 'abrir': {
      if (/^File is not encrypted/m.test(correr(0, `--password=${o.clave}`, '--show-encryption', '/0.pdf'))) throw Error('No tiene contraseña.');
      correr(0, `--password=${o.clave}`, '--decrypt', '/0.pdf', '/sale.pdf');
      return [sale()];
    }
    case 'comprimir': {
      const [ppp, calidad] = FOTOS[o.calidad];
      correr(0, '--optimize-images', '--jpeg-quality=90', '/0.pdf', '/1.pdf');   // las que no eran JPG pasan a serlo, si así ocupan menos
      q.FS.unlink('/0.pdf');
      correr(0, '--json-output', '--json-stream-data=file', '--json-stream-prefix=/f', '--decode-level=none', '/1.pdf', '/todo.json');
      const [cabeza, objetos] = JSON.parse(new TextDecoder().decode(q.FS.readFile('/todo.json'))).qpdf as [unknown, Record<string, Objeto>];
      const hojas = Object.values(objetos).map(x => x.value?.['/MediaBox']).filter(m => Array.isArray(m) && m.every(n => typeof n === 'number')) as number[][];
      const largo = Math.ceil(Math.max(0, ...hojas.map(m => Math.max(Math.abs(m[2] - m[0]), Math.abs(m[3] - m[1])))) / 72 * ppp) || 2000;
      const cambios: Record<string, Objeto> = {};
      for (const [clave, { stream: s }] of Object.entries(objetos)) {
        if (!s) continue;
        const d = s.dict, filtro = [d['/Filter']].flat();
        if (d['/Subtype'] === '/Image' && filtro.length === 1 && filtro[0] === '/DCTDecode' && !d['/Decode'] && !d['/Mask']) {
          const r = await rehacer(q.FS.readFile(s.datafile), largo, calidad);
          if (r) {
            const { '/DecodeParms': _, '/Length': __, ...resto } = d;
            q.FS.writeFile(s.datafile + 'n', r.datos);
            cambios[clave] = { stream: { dict: { ...resto, '/Width': r.w, '/Height': r.h }, datafile: s.datafile + 'n' } };
          }
        }
        q.FS.unlink(s.datafile);
      }
      q.FS.writeFile('/cambios.json', JSON.stringify({ qpdf: [cabeza, cambios] }));
      correr(0, '/1.pdf', '--update-from-json=/cambios.json', '--object-streams=generate', '--recompress-flate', '--compression-level=9', '/sale.pdf');
      const r = sale();
      if (r.length > entradas[0].length * .98) throw Error('No he conseguido que pese menos: ya va muy apretado.');
      return [r];
    }
  }
}
