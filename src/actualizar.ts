import { app, net } from 'electron';
import { autoUpdater, type BaseUpdater } from 'electron-updater';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HORA = 3_600_000, INTENTOS = 2;   // si una versión no se deja instalar sola, se queda el botón
const API = process.env.ATOMIC_CONVERT_VERSIONES ?? 'https://api.github.com/repos/bc-builds/atomic-convert';   // test/actualizacion.ps1 pone la suya
/** `sola`: se instala al cerrar */
interface Nueva { version: string; notas?: string; sola: boolean }
interface Bajada { version: string; exe: string; sha256: string }
let nueva: Nueva | null = null, bajada: Bajada | null = null, mirando: Promise<void> | null = null, cambia = () => {};
export const novedad = () => nueva;

/** Ha llegado entera pero no es la publicada: bajarla otra vez enseguida daría lo mismo */
class Mala extends Error {}

const datos = (f: string) => join(app.getPath('userData'), f), registro = () => datos('actualizar.log'), apuntes = () => datos('actualizacion.json');
/** Si ya se había abierto alguna vez antes de ahora */
export const yaUsada = () => existsSync(registro());
const seActualiza = () => app.isPackaged && process.platform === 'win32';

function apuntar(x: unknown) {
  try { appendFileSync(registro(), `${new Date().toISOString()} ${x instanceof Error ? x.stack : x}\n`); } catch { /* sin registro se vive */ }
}
function intentos(version: string): number {
  try { const a = JSON.parse(readFileSync(apuntes(), 'utf8')); return a.version === version ? a.intentos : 0; } catch { return 0; }
}
const suma = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');

/** Busca versiones nuevas al abrir y cada 6 horas, y las baja por detrás. `alCambiar`: hay algo que enseñar */
export function vigilar(alCambiar: () => void) {
  if (!seActualiza()) return;
  cambia = alCambiar;
  try { if (statSync(registro()).size > 300_000) writeFileSync(registro(), readFileSync(registro(), 'utf8').slice(-100_000)); } catch { /* aún no hay */ }
  apuntar(`--- Abierta la ${app.getVersion()}`);
  try {
    const a = JSON.parse(readFileSync(apuntes(), 'utf8'));
    if (a.version === app.getVersion()) { apuntar(`La ${a.version} ha quedado instalada`); rmSync(apuntes()); }
    else apuntar(`La ${a.version} no se ha llegado a instalar sola. Intentos: ${a.intentos}`);
  } catch { /* nada pendiente */ }
  autoUpdater.logger = { info: apuntar, warn: apuntar, error: apuntar };
  autoUpdater.on('error', () => {});   // ya queda en el registro
  autoUpdater.autoDownload = autoUpdater.autoInstallOnAppQuit = false;   // cuándo, lo decide este archivo
  autoUpdater.disableWebInstaller = true;
  const otra = () => void mirar().then(() => 6 * HORA, e => e instanceof Mala ? 6 * HORA : HORA / 6).then(espera => setTimeout(otra, espera));
  otra();
}

/** Mira y, si toca, baja. Si ya se estaba en ello, es lo mismo */
const mirar = () => mirando ??= (async () => {
  const r = await autoUpdater.checkForUpdates(), version = r?.updateInfo.version;
  apuntar(`Tengo la ${app.getVersion()}, la última es la ${version}`);
  if (!r?.isUpdateAvailable || !version || bajada?.version === version) return;
  const notas = typeof r.updateInfo.releaseNotes === 'string' ? r.updateInfo.releaseNotes : undefined, sola = intentos(version) < INTENTOS;
  if (sola) await bajar(version); else apuntar(`La ${version} ya ha fallado ${INTENTOS} veces: no insisto`);
  nueva = { version, notas, sola };
  cambia();
})().finally(() => { mirando = null; });

/** Deja el instalador en disco, comprobado contra lo que publica GitHub */
async function bajar(version: string) {
  bajada = null;
  const r = await net.fetch(`${API}/releases/tags/v${version}`, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw Error(`GitHub contesta ${r.status} al pedir la huella`);
  const exe = ((await r.json()).assets as { name: string; digest?: string }[]).find(a => a.name.endsWith('.exe'));
  if (!exe?.digest?.startsWith('sha256:')) throw Error('La versión no trae huella');
  const [f] = await autoUpdater.downloadUpdate(), sha256 = exe.digest.slice(7).toLowerCase();
  if (suma(f) !== sha256) { rmSync(f, { force: true }); const e = new Mala(`El instalador de la ${version} no coincide con el publicado: borrado`); apuntar(e.message); throw e; }
  bajada = { version, exe: f, sha256 };
  apuntar(`La ${version} está bajada y comprobada`);
}

/** Justo antes de lanzarlo, por si alguien lo ha tocado desde que se bajó */
function lanzar(reabrir: boolean): boolean {
  const b = bajada!;
  bajada = null;
  if (!existsSync(b.exe) || suma(b.exe) !== b.sha256) { rmSync(b.exe, { force: true }); apuntar('El instalador ha cambiado desde que se bajó: borrado'); return false; }
  apuntar(`Instalando la ${b.version}`);
  return (autoUpdater as BaseUpdater).install(true, reabrir);
}

/** Al cerrar la app. Con `pega` (un trabajo a medias, Windows apagándose) se deja para la próxima */
export function instalarAlCerrar(pega: string) {
  if (!bajada || !nueva?.sola) return;
  if (pega) return apuntar(`No instalo la ${bajada.version}: ${pega}`);
  try {
    writeFileSync(apuntes(), JSON.stringify({ version: bajada.version, intentos: intentos(bajada.version) + 1 }));
    lanzar(false);
  } catch (e) { apuntar(e); }
}

/** El botón: la pone ya y vuelve a abrir la app */
export async function instalar() {
  if (!nueva) return;
  if (!bajada) await bajar(nueva.version);
  if (!lanzar(true)) throw Error('no se ha podido lanzar el instalador');
  app.quit();
}

export async function buscar(): Promise<string> {
  if (!seActualiza()) return 'Solo se actualiza la app instalada.';
  if (mirando) return 'Ya estoy en ello. Te aviso si hay algo.';
  const r = await autoUpdater.checkForUpdates();
  if (!r?.isUpdateAvailable) return 'Tienes la última versión.';
  if (nueva?.version === r.updateInfo.version) return `Hay versión nueva: ${nueva.version}. La tienes arriba.`;
  mirar().catch(() => {});
  return `Bajando la ${r.updateInfo.version}. Te aviso cuando esté.`;
}
