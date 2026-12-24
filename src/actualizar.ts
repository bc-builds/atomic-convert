import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HORA = 3_600_000;
type Nueva = { version: string; notas?: string };
let avisada: (v: Nueva) => void, lista = '';
/** La versión nueva, cuando ya está bajada. Si no hay, no se resuelve nunca */
export const novedad = new Promise<Nueva>(ok => { avisada = ok; });

const registro = () => join(app.getPath('userData'), 'actualizar.log');
/** Si ya se había abierto alguna vez antes de ahora */
export const yaUsada = () => existsSync(registro());

/** Baja las versiones nuevas de Releases por detrás. Se instalan al cerrar la app o al pedirlo, nunca solas a mitad de nada */
export function vigilar() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  const f = registro();
  const apuntar = (x: unknown) => { try { appendFileSync(f, `${new Date().toISOString()} ${x instanceof Error ? x.stack : x}\n`); } catch { /* sin registro se vive */ } };
  try { writeFileSync(f, ''); } catch { /* igual */ }
  autoUpdater.logger = { info: apuntar, warn: apuntar, error: apuntar };
  autoUpdater.on('error', () => {});   // sin internet no pasa nada: se vuelve a mirar luego
  autoUpdater.on('update-downloaded', i => { lista = i.version; avisada({ version: i.version, notas: typeof i.releaseNotes === 'string' ? i.releaseNotes : undefined }); });
  const mirar = () => void autoUpdater.checkForUpdates().then(() => HORA, () => HORA / 12).then(espera => { if (!lista) setTimeout(mirar, espera); });
  mirar();
}
export async function buscar(): Promise<string> {
  if (!app.isPackaged || process.platform !== 'win32') return 'Solo se actualiza la app instalada.';
  if (lista) return `La ${lista} ya está bajada. Reinicia para ponerla.`;
  const r = await autoUpdater.checkForUpdates();
  return r?.isUpdateAvailable ? `Bajando la ${r.updateInfo.version}. Te aviso cuando esté.` : 'Tienes la última versión.';
}
export const instalar = () => autoUpdater.quitAndInstall(true, true);
