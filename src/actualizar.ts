import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const HORA = 3_600_000;
let avisada: (v: { version: string }) => void;
/** La versión nueva, cuando ya está bajada. Si no hay, no se resuelve nunca */
export const novedad = new Promise<{ version: string }>(ok => { avisada = ok; });

/** Baja las versiones nuevas de Releases por detrás. Se instalan al cerrar la app o al pedirlo, nunca solas a mitad de nada */
export function vigilar() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  const f = join(app.getPath('userData'), 'actualizar.log');
  const apuntar = (x: unknown) => { try { appendFileSync(f, `${new Date().toISOString()} ${x instanceof Error ? x.stack : x}\n`); } catch { /* sin registro se vive */ } };
  try { writeFileSync(f, ''); } catch { /* igual */ }
  autoUpdater.logger = { info: apuntar, warn: apuntar, error: apuntar };
  autoUpdater.on('error', () => {});   // sin internet no pasa nada: se vuelve a mirar luego
  let lista = false;
  autoUpdater.on('update-downloaded', i => { lista = true; avisada({ version: i.version }); });
  const mirar = () => void autoUpdater.checkForUpdates().then(() => HORA, () => HORA / 12).then(espera => { if (!lista) setTimeout(mirar, espera); });
  mirar();
}
export const instalar = () => autoUpdater.quitAndInstall(true, true);
