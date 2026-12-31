import { app, BrowserWindow, dialog, ipcMain, Menu, net, powerMonitor, protocol, session, shell } from 'electron';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, open, readdir, readFile, rename, copyFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { conCalidad, conCaudal, GRAFICAS } from '../ui/motores/grafica';
import { abrirEnPlayer, hayPlayer } from './player';
import { buscar, instalar, instalarAlCerrar, novedad, vigilar, yaUsada } from './actualizar';

const UI = join(__dirname, 'ui');
const win = process.platform === 'win32', mac = process.platform === 'darwin';
let ventana: BrowserWindow | null = null;
let proceso: ChildProcess | null = null;
const cancelados = new WeakSet<ChildProcess>();

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.commandLine.appendSwitch('disable-component-update');   // Chromium no baja nada por su cuenta
app.setAppUserModelId('app.atomicconvert');
if (process.env.ATOMIC_CONVERT_DATOS) app.setPath('userData', process.env.ATOMIC_CONVERT_DATOS);
const usada = yaUsada();
let quedan = 0, apagando = false;   // conversiones a medias, y el ordenador apagándose

// Con el clic derecho Windows abre la app una vez por archivo: las de más le pasan el suyo a la primera y se cierran
const esArchivo = (r: string) => { try { return isAbsolute(r) && statSync(r).isFile(); } catch { return false; } };
const llegados = process.argv.slice(1).filter(esArchivo);
if (!app.requestSingleInstanceLock({ llegados })) app.exit();
let avisar: NodeJS.Timeout | undefined;
function llegan(r: string[]) {
  llegados.push(...r);
  clearTimeout(avisar);
  avisar = setTimeout(() => ventana?.webContents.send('llegan'), 200);   // llegan en ráfaga: mejor todos juntos
  if (ventana?.isMinimized()) ventana.restore();
  ventana?.focus();
}
app.on('second-instance', (_e, _args, _dir, d) => llegan((d as { llegados?: string[] } | null)?.llegados ?? []));
app.on('open-file', (e, r) => { e.preventDefault(); if (esArchivo(r)) llegan([r]); });   // Mac: «Abrir con» y soltar sobre el icono

/** Un fallo que se le cuenta tal cual a quien usa la app */
class Aviso extends Error {}

const ajustes = () => join(app.getPath('userData'), 'ajustes.json');
function carpeta(): string {
  if (process.env.ATOMIC_CONVERT_CARPETA) return process.env.ATOMIC_CONVERT_CARPETA;
  try { const c = JSON.parse(readFileSync(ajustes(), 'utf8')).carpeta; if (c && existsSync(c)) return c; } catch { /* aún sin ajustes */ }
  return join(app.getPath('downloads'), 'Atomic Convert');
}
const temporal = () => join(app.getPath('temp'), 'atomic-convert-' + process.pid);

const ffmpeg = () => win || mac ? join(app.isPackaged ? process.resourcesPath : join(__dirname, '..', 'bin', process.platform), win ? 'ffmpeg.exe' : 'ffmpeg') : 'ffmpeg';
function libreoffice(): string | null {
  const sitios = win ? [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map(p => join(p!, 'LibreOffice', 'program', 'soffice.exe'))
    : ['/Applications/LibreOffice.app/Contents/MacOS/soffice', '/usr/bin/soffice', '/usr/bin/libreoffice', '/snap/bin/libreoffice'];
  return process.env.ATOMIC_CONVERT_SIN_OFICINA ? null : sitios.find(existsSync) ?? null;
}

// ---- archivos: la interfaz solo maneja números; las rutas no salen de aquí ----
const rutas = new Map<string, string>();
const ruta = (id: string) => { const r = rutas.get(id); if (!r) throw new Aviso('Ese archivo ya no está.'); return r; };
async function apuntar(r: string) {
  const id = randomUUID(), s = await stat(r);
  if (!s.isFile()) throw new Aviso('Es una carpeta: suelta los archivos de dentro.');
  rutas.set(id, r);
  return { id, nombre: basename(r).normalize(), bytes: s.size };   // macOS da la ñ y las tildes partidas en dos
}
const limpio = (n: string) => n.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '_$1').slice(-180) || 'archivo';
/** Reserva un nombre libre, para no pisar nunca nada: foto.jpg, foto (2).jpg… */
async function hueco(dir: string, nombre: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  nombre = limpio(nombre);
  const e = /\.tar\.gz$/.test(nombre) ? '.tar.gz' : extname(nombre), base = nombre.slice(0, nombre.length - e.length);
  for (let i = 1; ; i++) {
    const r = join(dir, i === 1 ? nombre : `${base} (${i})${e}`);
    try { await (await open(r, 'wx')).close(); return r; } catch (x) { if ((x as NodeJS.ErrnoException).code !== 'EEXIST') throw x; }
  }
}

/** Lanza un programa, sin ventana ni consola, y devuelve lo que ha dicho por error */
function correr(prog: string, args: string[], alSalir?: (s: string) => void): Promise<{ codigo: number | null; dicho: string }> {
  return new Promise((ok, mal) => {
    const p = proceso = spawn(prog, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let dicho = '';
    p.stderr!.on('data', d => { dicho = (dicho + d).slice(-60000); });
    p.stdout!.on('data', d => alSalir?.(String(d)));
    p.on('error', e => { proceso = null; mal((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Aviso(`Falta ${basename(prog)}.`) : e); });
    p.on('close', codigo => { if (proceso === p) proceso = null; cancelados.has(p) ? mal(new Aviso('Cancelado')) : ok({ codigo, dicho }); });
  });
}

/** Que ffmpeg traiga el códec no dice nada de la gráfica ni de su controlador: hay que probar. Con las mismas opciones que luego se usan */
const sirve = (g: string) => new Promise<boolean>(ok => execFile(ffmpeg(), ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=0.5',
  ...[conCalidad(g, 1), conCaudal(g, 1000)].flatMap(x => ['-map', '0:v', ...x, '-pix_fmt', 'nv12', '-f', 'null', '-'])], { windowsHide: true, timeout: 15000 }, e => ok(!e)));
let grafica: Promise<string> | null = null;
async function buscarGrafica() {
  if (process.env.ATOMIC_CONVERT_GRAFICA) return process.env.ATOMIC_CONVERT_GRAFICA;   // para las pruebas
  for (const g of Object.keys(GRAFICAS)) if (await sirve(g)) return g;
  return '';
}

const acciones: Record<string, (...d: any[]) => unknown> = {
  estado: () => ({ carpeta: carpeta(), oficina: !!libreoffice(), usada, version: app.getVersion(), player: hayPlayer() }),
  novedad: () => novedad(),
  // 0 es que aún no se sabe cuánto falta: la barra va y viene
  progreso: (x: number | null) => ventana?.setProgressBar(x === null ? -1 : x || 2, { mode: x === null ? 'none' : x ? 'normal' : 'indeterminate' }),
  trabajando: (n: number) => { quedan = n; },
  buscar: () => buscar().catch(() => { throw new Aviso('No he podido mirar si hay versión nueva. Revisa tu conexión y prueba otra vez.'); }),
  async actualizar() {
    if (quedan) throw new Aviso('Espera a que acabe la conversión y vuelve a darle');
    await instalar().catch(() => { throw new Aviso('No he podido poner la versión nueva. Prueba más tarde.'); });
  },
  compartidos: async () => (await Promise.allSettled(llegados.splice(0).map(apuntar))).flatMap(x => x.status === 'fulfilled' ? [x.value] : []),
  grafica: () => grafica ??= buscarGrafica(),
  registrar: (r: string) => apuntar(r),
  async pegado(nombre: string, datos: Uint8Array) {
    const r = await hueco(temporal(), nombre || 'pegado.png');
    await writeFile(r, datos);
    return apuntar(r);
  },
  async leer(id: string) { return new Uint8Array(await readFile(ruta(id))); },
  async guardar(sub: string, nombre: string, datos: Uint8Array) {
    const r = await hueco(sub ? join(carpeta(), limpio(sub)) : carpeta(), nombre);
    try { await writeFile(r, datos); } catch (e) { await unlink(r).catch(() => {}); throw e; }
    return apuntar(r);
  },
  async mirar(id: string) { return (await correr(ffmpeg(), ['-hide_banner', '-i', ruta(id)])).dicho; },
  async ffmpeg(id: string, pasadas: string[][], nombre: string, tope: number, corte: { desde: number; dura: number } | null, n: number) {
    await mkdir(temporal(), { recursive: true });
    const clave = randomUUID(), medio = join(temporal(), clave + extname(nombre));   // a medias nunca aparece en la carpeta
    try {
      for (const [i, args] of pasadas.entries()) {
        const pasada = pasadas.length > 1 ? ['-pass', String(i + 1), '-passlogfile', join(temporal(), clave)] : [];
        const { codigo, dicho } = await correr(ffmpeg(), ['-hide_banner', '-nostdin', '-y', ...(corte ? ['-ss', String(corte.desde), '-t', String(corte.dura)] : []), '-i', ruta(id), ...args, ...pasada, '-progress', 'pipe:1', '-nostats',
          ...(i < pasadas.length - 1 ? ['-f', 'null', '-'] : [medio])], s => {
          const t = /out_time_us=(\d+)/.exec(s);
          if (t) ventana?.webContents.send('avance', n, Number(t[1]) / 1e6, i);
        });
        if (codigo !== 0) { console.error(dicho); throw new Aviso(/No space left/.test(dicho) ? 'No queda sitio en el disco.' : 'ffmpeg no ha podido con este archivo. Puede que esté dañado.'); }
      }
      const { size } = await stat(medio);
      if (tope && size > tope) return { sobra: size };
      const fin = await hueco(carpeta(), nombre);
      await rename(medio, fin).catch(() => copyFile(medio, fin));   // en otro disco no se puede mover
      return apuntar(fin);
    } finally { for (const x of await readdir(temporal())) if (x.startsWith(clave)) await rm(join(temporal(), x), { force: true }); }
  },
  cancelar() { if (proceso) { cancelados.add(proceso); proceso.kill('SIGKILL'); } },
  async abrir(id: string) { const e = await shell.openPath(ruta(id)); if (e) throw new Aviso('No tienes ningún programa que abra esto.'); },
  async enPlayer(id: string) { await abrirEnPlayer(ruta(id)).catch(() => { throw new Aviso('No he podido abrir Atomic Player. ¿Sigue instalado?'); }); },
  ensenar: (id: string) => shell.showItemInFolder(ruta(id)),
  async cambiarCarpeta() {
    const r = await dialog.showOpenDialog(ventana!, { title: 'Dónde guardar lo convertido', defaultPath: carpeta(), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled) return null;
    writeFileSync(ajustes(), JSON.stringify({ carpeta: r.filePaths[0] }));
    return r.filePaths[0];
  },
  /** Imprime el documento con Chromium, en una ventana escondida sin guiones ni internet */
  async pdf(html: string, apaisado: boolean) {
    await mkdir(temporal(), { recursive: true });
    const f = join(temporal(), randomUUID() + '.html');
    await writeFile(f, html);
    const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, partition: 'imprimir' } });
    try {
      await w.loadURL(pathToFileURL(f).href);
      return new Uint8Array(await w.webContents.printToPDF({ pageSize: 'A4', landscape: apaisado, printBackground: true, preferCSSPageSize: !apaisado }));
    } finally { w.destroy(); await rm(f, { force: true }); }
  },
  async oficina(id: string, a: string) {
    const lo = libreoffice();
    if (!lo) throw new Aviso('Para este formato hace falta LibreOffice, que es gratis.');
    await mkdir(temporal(), { recursive: true });
    const dir = await mkdtemp(join(temporal(), 'lo-')), origen = ruta(id);
    try {
      // perfil propio: así funciona aunque tengas LibreOffice abierto
      await correr(lo, [`-env:UserInstallation=${pathToFileURL(join(app.getPath('userData'), 'libreoffice')).href}`, '--headless', '--norestore', '--convert-to', a, '--outdir', dir, origen]);
      const sale = (await readdir(dir))[0];
      if (!sale) throw new Aviso('LibreOffice no ha podido con este archivo. Puede que esté dañado o tenga contraseña.');
      return new Uint8Array(await readFile(join(dir, sale)));
    } finally { await rm(dir, { recursive: true, force: true }); }
  },
};
ipcMain.handle('pedir', async (ev, que: string, ...datos: unknown[]) => {
  if (ev.sender !== ventana?.webContents || !Object.hasOwn(acciones, que)) return { error: 'No permitido' };
  try { return { datos: await acciones[que](...datos) }; } catch (e) {
    if (e instanceof Aviso) return { error: e.message };
    console.error(que, e);
    const c = (e as NodeJS.ErrnoException).code;
    return { error: c === 'ENOSPC' ? 'No queda sitio en el disco.' : c === 'ENOENT' ? 'El archivo ya no está donde estaba.'
      : ['EACCES', 'EPERM', 'EBUSY'].includes(c ?? '') ? mac ? 'macOS no me deja tocar ese archivo o esa carpeta. Dale permiso en Ajustes del Sistema, Privacidad y seguridad, Archivos y carpetas.' : 'Windows no me deja tocar ese archivo o esa carpeta.' : 'Algo ha fallado.' };
  }
});

/** Un archivo de los que se han soltado, a trozos, para el reproductor de «Recortar» */
async function servir(pet: Request): Promise<Response> {
  const r = rutas.get(new URL(pet.url).pathname.slice(9)), bytes = r ? (await stat(r).catch(() => null))?.size : 0;
  if (!r || !bytes) return new Response(null, { status: 404 });
  const m = /^bytes=(\d+)-(\d*)$/.exec(pet.headers.get('range') ?? ''), start = m ? +m[1] : 0, end = Math.min(m?.[2] ? +m[2] : bytes, bytes - 1);
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${bytes}` } });
  return new Response(Readable.toWeb(createReadStream(r, { start, end })) as unknown as ReadableStream, { status: m ? 206 : 200, headers: { 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1),
    'Content-Type': 'application/octet-stream', ...(m ? { 'Content-Range': `bytes ${start}-${end}/${bytes}` } : {}) } });
}

// Solo en Mac: sin menú no van ni Cmd+Q ni copiar y pegar
const MENU: Electron.MenuItemConstructorOptions[] = [
  { role: 'appMenu', submenu: [{ role: 'about', label: 'Acerca de Atomic Convert' }, { type: 'separator' }, { role: 'hide', label: 'Ocultar Atomic Convert' }, { role: 'hideOthers', label: 'Ocultar otros' },
    { role: 'unhide', label: 'Mostrar todo' }, { type: 'separator' }, { role: 'quit', label: 'Salir de Atomic Convert' }] },
  { role: 'editMenu', label: 'Edición', submenu: [{ role: 'undo', label: 'Deshacer' }, { role: 'redo', label: 'Rehacer' }, { type: 'separator' }, { role: 'cut', label: 'Cortar' }, { role: 'copy', label: 'Copiar' },
    { role: 'paste', label: 'Pegar' }, { role: 'selectAll', label: 'Seleccionar todo' }] },
  { role: 'windowMenu', label: 'Ventana', submenu: [{ role: 'minimize', label: 'Minimizar' }, { role: 'close', label: 'Cerrar' }] },
];

app.whenReady().then(() => {
  mkdirSync(temporal(), { recursive: true });
  protocol.handle('app', pet => {
    if (new URL(pet.url).pathname.startsWith('/entrada/')) return servir(pet);
    const f = join(UI, decodeURIComponent(new URL(pet.url).pathname));
    return f.startsWith(UI + sep) && existsSync(f) ? net.fetch(pathToFileURL(f).href) : new Response(null, { status: 404 });
  });
  // al imprimir un html ajeno, ni internet ni otros archivos del disco
  session.fromPartition('imprimir').webRequest.onBeforeRequest((d, sigue) =>
    sigue({ cancel: !(d.url.startsWith('data:') || (d.resourceType === 'mainFrame' && d.url.startsWith(pathToFileURL(temporal()).href))) }));

  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate(MENU) : null);
  ventana = new BrowserWindow({ width: 1240, height: 860, minWidth: 420, minHeight: 560, backgroundColor: '#000000', title: 'Atomic Convert',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#000000', symbolColor: '#ededed', height: 32 },
    icon: join(UI, 'icono.png'), webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } });
  ventana.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  ventana.webContents.on('will-navigate', e => e.preventDefault());
  void ventana.loadURL('app://ui/index.html');
  ventana.on('closed', () => { ventana = null; app.quit(); });
  for (const e of ['query-session-end', 'session-end'] as const) ventana.on(e as 'session-end', () => { apagando = true; });
  if (mac) powerMonitor.on('shutdown', () => { apagando = true; });
  vigilar(() => ventana?.webContents.send('version'));
});
app.on('quit', () => {
  proceso?.kill('SIGKILL');
  // Windows tarda un poco en soltar lo que tenía abierto ffmpeg; un error aquí dejaría la app sin cerrar
  try { rmSync(temporal(), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { console.error(e); }
  instalarAlCerrar(apagando ? 'el ordenador se está apagando' : quedan ? 'había una conversión a medias' : '');
});
