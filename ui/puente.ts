// Lo que la interfaz le pide al aparato. En el ordenador responde Electron (src/preload.ts); en Android, Kotlin.
export interface Entrada { id: string; nombre: string; bytes: number }
/** `con`: quién ha hecho el vídeo, si se pidió la gráfica */
export interface Salida { id: string; nombre: string; bytes: number; con?: string }
/** `notas` es su novedades.json; `sola`, que se instala al cerrar; `conDatos`, que esta conexión se paga */
export interface Nueva { version: string; notas?: string; sola?: boolean; lista?: boolean; bytes?: number; conDatos?: boolean }
/** Solo de `desde` en adelante, `dura` segundos */
export interface Trozo { desde: number; dura: number }
export type Avance = (segundos: number, pasada: number) => void;
export interface Puente {
  movil: boolean;
  /** `usada`: ya estaba instalada de antes, así que esta versión es una actualización */
  estado(): Promise<{ carpeta: string; oficina: boolean; usada: boolean; version: string; /** Está Atomic Player */ player: boolean }>;
  /** La versión nueva, si la hay. En el ordenador ya viene bajada; en Android, según `lista`, puede faltar `bajar` */
  novedad(): Promise<Nueva | null>;
  /** Solo ordenador: hay algo nuevo en `novedad` */
  alHaberVersion?(f: () => void): void;
  bajar?(avance: Avance): Promise<void>;
  /** Solo ordenador: mira ahora mismo y cuenta lo que hay */
  buscar?(): Promise<string>;
  /** Instala la que está bajada */
  actualizar(): Promise<void>;
  leer(id: string): Promise<Uint8Array>;
  guardar(subcarpeta: string, nombre: string, datos: Uint8Array): Promise<Salida>;
  /** Lo que ffmpeg cuenta de un archivo, en crudo */
  mirar(id: string): Promise<string>;
  /** Una o dos pasadas (la primera solo mide). Si el resultado pasa de `tope` no lo guarda y dice cuánto ha ocupado */
  ffmpeg(id: string, pasadas: string[][], nombre: string, tope: number, corte: Trozo | null, avance: Avance): Promise<Salida | { sobra: number }>;
  cancelar(): void;
  abrir(id: string): Promise<void>;
  enPlayer(id: string): Promise<void>;
  ensenar(id: string): Promise<void>;
  /** Solo ordenador */
  registrar?(f: File): Promise<Entrada>;
  pdf?(html: string, apaisado: boolean): Promise<Uint8Array>;
  oficina?(id: string, a: string): Promise<Uint8Array>;
  /** El códec de la tarjeta gráfica que funciona en este equipo, o nada */
  grafica?(): Promise<string>;
  cambiarCarpeta?(): Promise<string | null>;
  /** Avisa de que hay `compartidos` nuevos con la app ya abierta */
  alLlegar?(f: () => void): void;
  /** Lo que entra desde fuera: «Compartir» en Android, clic derecho en Windows */
  compartidos(): Promise<Entrada[]>;
  /** Solo Android */
  elegir?(): Promise<Entrada[]>;
  compartir?(ids: string[]): void;
  trabajando?(quedan: number): void;
  /** De 0 a 1, en la barra de tareas. null: ya no hay nada */
  progreso?(parte: number | null): void;
}

interface Kotlin {
  pedir(n: number, que: string, datos: string): void;
  trozo(salida: string, base64: string): boolean;
  cancelar(): void;
  compartir(ids: string): void;
  trabajando(quedan: number): void;
}
declare global { interface Window { Nativo?: Kotlin; ordenador?: Puente; responder?: unknown; avance?: unknown } }

function android(k: Kotlin): Puente {
  const pendientes = new Map<number, { ok: (x: never) => void; mal: (e: Error) => void; avance?: Avance }>();
  let turno = 0;
  window.responder = (n: number, r: { datos?: never; error?: string }) => {
    const p = pendientes.get(n);
    pendientes.delete(n);
    if (r.error) p?.mal(Error(r.error)); else p?.ok(r.datos as never);
  };
  window.avance = (n: number, s: number, i: number) => pendientes.get(n)?.avance?.(s, i);
  const pedir = <T>(que: string, datos: object = {}, avance?: Avance) => new Promise<T>((ok, mal) => {
    pendientes.set(++turno, { ok: ok as never, mal, avance });
    k.pedir(turno, que, JSON.stringify(datos));
  });
  return {
    movil: true,
    estado: () => pedir('estado'),
    novedad: () => pedir('novedad'),
    bajar: avance => pedir('bajar', {}, avance),
    actualizar: () => pedir('actualizar'),
    async leer(id) {
      const r = await fetch('/entrada/' + id);
      if (!r.ok) throw Error('No puedo leer el archivo. ¿Sigue donde estaba?');
      return new Uint8Array(await r.arrayBuffer());
    },
    async guardar(subcarpeta, nombre, datos) {
      const salida = await pedir<string>('crear', {});
      const T = 768 * 1024;   // múltiplo de 3: cada trozo es base64 completo
      for (let i = 0; i < datos.length; i += T) {
        const s = datos.subarray(i, i + T), partes: string[] = [];
        for (let j = 0; j < s.length; j += 8192) partes.push(String.fromCharCode(...s.subarray(j, j + 8192)));
        if (!k.trozo(salida, btoa(partes.join('')))) throw Error('No he podido guardar. ¿Queda sitio en el móvil?');
      }
      return pedir('publicar', { salida, subcarpeta, nombre });
    },
    mirar: id => pedir('mirar', { id }),
    ffmpeg: (id, pasadas, nombre, tope, corte, avance) => pedir('ffmpeg', { id, pasadas, nombre, tope, desde: corte?.desde ?? 0, dura: corte?.dura ?? 0 }, avance),
    cancelar: () => k.cancelar(),
    abrir: id => pedir('abrir', { id }),
    enPlayer: id => pedir('enPlayer', { id }),
    ensenar: id => pedir('ensenar', { id }),
    elegir: () => pedir('elegir'),
    compartidos: () => pedir('compartidos'),
    compartir: ids => k.compartir(JSON.stringify(ids)),
    trabajando: n => k.trabajando(n),
  };
}
export const puente: Puente = window.ordenador ?? android(window.Nativo!);
