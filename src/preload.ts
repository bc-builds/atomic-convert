import { contextBridge, ipcRenderer, webUtils } from 'electron';

let turno = 0;
const avances = new Map<number, (s: number, i: number) => void>();
ipcRenderer.on('avance', (_e, n: number, s: number, i: number) => avances.get(n)?.(s, i));
const pedir = async (que: string, ...datos: unknown[]) => {
  const r = await ipcRenderer.invoke('pedir', que, ...datos);   // los errores vuelven como dato: así llega el mensaje limpio
  if (r.error) throw Error(r.error);
  return r.datos;
};
contextBridge.exposeInMainWorld('ordenador', {
  movil: false,
  estado: () => pedir('estado'),
  novedad: () => pedir('novedad'),
  buscar: () => pedir('buscar'),
  grafica: () => pedir('grafica'),
  alHaberVersion: (f: () => void) => { ipcRenderer.on('version', () => f()); },
  progreso: (x: number | null) => { void pedir('progreso', x); },
  trabajando: (n: number) => { void pedir('trabajando', n); },
  actualizar: () => { void pedir('actualizar'); },
  compartidos: () => pedir('compartidos'),
  alLlegar: (f: () => void) => { ipcRenderer.on('llegan', () => f()); },
  registrar: async (f: File) => {
    const ruta = webUtils.getPathForFile(f);
    return ruta ? pedir('registrar', ruta) : pedir('pegado', f.name, new Uint8Array(await f.arrayBuffer()));   // pegado: no está en disco
  },
  leer: (id: string) => pedir('leer', id),
  guardar: (sub: string, nombre: string, datos: Uint8Array) => pedir('guardar', sub, nombre, datos),
  mirar: (id: string) => pedir('mirar', id),
  ffmpeg: async (id: string, pasadas: string[][], nombre: string, tope: number, corte: { desde: number; dura: number } | null, avance: (s: number, i: number) => void) => {
    const n = ++turno;
    avances.set(n, avance);
    try { return await pedir('ffmpeg', id, pasadas, nombre, tope, corte, n); } finally { avances.delete(n); }
  },
  cancelar: () => { void pedir('cancelar'); },
  abrir: (id: string) => pedir('abrir', id),
  enPlayer: (id: string) => pedir('enPlayer', id),
  ensenar: (id: string) => pedir('ensenar', id),
  pdf: (html: string, apaisado: boolean) => pedir('pdf', html, apaisado),
  oficina: (id: string, a: string) => pedir('oficina', id, a),
  cambiarCarpeta: () => pedir('cambiarCarpeta'),
});
