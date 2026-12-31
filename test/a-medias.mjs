// Cierra la app con una conversión a medias y la versión nueva ya bajada: no se tiene que instalar
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { _electron } from 'playwright-core';

const M = mkdtempSync(join(tmpdir(), 'medias '));
const win = process.platform === 'win32';
execFileSync(join(dirname(process.env.APP), win ? 'resources/ffmpeg.exe' : '../Resources/ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:d=60', '-c:v', 'libx264', '-preset', 'ultrafast', join(M, 'largo.mp4')]);
const app = await _electron.launch({ executablePath: process.env.APP, env: { ...process.env, ATOMIC_CONVERT_CARPETA: M } }), p = await app.firstWindow();
await p.waitForSelector('#novedad:not([hidden])', { timeout: 90000 });
console.log(await p.innerText('#novedad p'), '/', await p.innerText('#novedad button'));
await p.setInputFiles('#archivos', join(M, 'largo.mp4'));
await p.waitForSelector('.ficha input[value=webm]', { state: 'attached' });
await p.evaluate(() => { const i = document.querySelector('.ficha input[value=webm]'); i.click(); i.form.querySelector('.lleno').click(); });
await p.waitForTimeout(3000);
await p.click('#novedad button');
await p.locator('#aviso', { hasText: 'Espera a que acabe' }).waitFor();
const proceso = app.process();
const cerrada = await Promise.race([app.close().then(() => true), new Promise(r => setTimeout(r, 20000, false))]);
if (!cerrada) { win ? execFileSync('taskkill', ['/PID', String(proceso.pid), '/T', '/F']) : proceso.kill('SIGKILL'); console.log('MAL: no se cierra con una conversión a medias'); process.exit(1); }

