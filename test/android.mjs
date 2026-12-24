// En un emulador con la app ya instalada: le comparte archivos como haría la galería, convierte y mira lo que queda en Descargas
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _android } from 'playwright-core';

const M = mkdtempSync(join(tmpdir(), 'android-')), sh = (...a) => execFileSync(a[0], a.slice(1), { encoding: 'utf8' }), adb = (...a) => sh('adb', ...a);
const video = ['-f', 'lavfi', '-i', 'testsrc2=s=320x240:d=2', '-f', 'lavfi', '-i', 'sine=440:d=2'];
sh('ffmpeg', '-v', 'error', ...video, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(M, 'clip.mp4'));
sh('ffmpeg', '-v', 'error', ...video.slice(0, 4), '-frames:v', '1', join(M, 'foto.png'));
writeFileSync(join(M, 'tabla.csv'), 'Código;Nombre\n00123;Peña\n');
writeFileSync(join(M, 'nota.txt'), 'Otoño en Núñez\n');
const muestras = [['clip.mp4', 'video/mp4', 'mp3', 'gif', 'webm', 'mkv'], ['foto.png', 'image/png', 'webp', 'avif', 'pdf'], ['nota.txt', 'text/plain', 'pdf', 'docx'], ['tabla.csv', 'text/csv', 'xlsx', 'pdf'],
  ['nota.pdf', 'application/pdf', 'jpg', 'docx', 'txt']]   // la nota.pdf es la que acaba de hacer la propia app;
adb('shell', 'pm grant app.atomicconvert android.permission.POST_NOTIFICATIONS');
for (const [n] of muestras) if (n !== 'nota.pdf') adb('push', join(M, n), '/sdcard/Download/' + n);
adb('shell', 'content call --uri content://media --method scan_volume --arg external_primary');
const buscar = () => Object.fromEntries([...adb('shell', 'content query --uri content://media/external/file --projection _id:_display_name').matchAll(/_id=(\d+), _display_name=(.+)/g)].map(m => [m[2].trim(), m[1]]));
let ids = buscar();

const compartir = (n, tipo) => {
  if (!ids[n]) ids = buscar();
  assert.ok(ids[n], `${n} no aparece en el móvil`);
  const u = 'content://media/external/file/' + ids[n];
  adb('shell', `am start -W -n app.atomicconvert/.MainActivity -a android.intent.action.SEND -d ${u} -t ${tipo} --eu android.intent.extra.STREAM ${u} --grant-read-uri-permission`);
};
// hace de GitHub: la app tiene que avisar de esta versión
const github = createServer((q, s) => s.end(q.url === `/repos/${process.env.GITHUB_REPOSITORY}/releases/latest`
  ? JSON.stringify({ tag_name: 'v0.9.0', assets: ['arm64-v8a', 'x86_64'].map(a => ({ name: `Atomic-Convert-0.9.0-${a}.apk`, browser_download_url: `https://github.com/${a}.apk` })) }) : '{}')).listen(8124);
const [movil] = await _android.devices();
let p;
for (const [n, tipo, ...aes] of muestras) for (const a of aes) {
  compartir(n, tipo);
  if (!p) {
    p = await (await movil.webView({ pkg: 'app.atomicconvert' }, { timeout: 60000 })).page();
    p.on('console', m => { if (m.type() === 'error') console.log('consola:', m.text().slice(0, 300)); });
  }
  await p.waitForSelector('.ficha .lleno', { timeout: 30000 });
  const antes = await p.locator('.casilla').count();
  await p.evaluate(x => { const i = document.querySelector(`.ficha input[value="${x}"]`); i.click(); i.form.querySelector('.lleno').click(); }, a);
  const c = p.locator('.casilla').nth(antes);
  await c.getByText('Quitar', { exact: true }).waitFor({ timeout: 120000 });
  const estado = (await c.locator('.estado').textContent()).trim();
  console.log(`${n} → ${a}: ${estado}`);
  assert.match(estado, /^Guardado/);
}
// que no pase de 0,05 MB (dos pasadas de ffmpeg)
compartir('clip.mp4', 'video/mp4');
await p.waitForSelector('.ficha .lleno', { timeout: 30000 });
await p.evaluate(() => { const i = document.querySelector('.ficha input[value=mp4]'); i.click(); i.form.tope.value = '0,05'; i.form.querySelector('.lleno').click(); });
await p.locator('.casilla').last().getByText('Quitar', { exact: true }).waitFor({ timeout: 120000 });
adb('pull', '/sdcard/Download/Atomic Convert', M);
const D = join(M, 'Atomic Convert');
console.log(sh('ls', '-la', D), 'WebView', await p.evaluate(() => navigator.userAgent.match(/Chrome\/\d+/)[0]));
const chico = statSync(join(D, 'clip.mp4')).size;
console.log('clip.mp4 en 0,05 MB:', chico);
assert.ok(chico > 25000 && chico <= 50000);
for (const a of ['mp3', 'webm', 'mkv', 'mp4']) {
  const d = parseFloat(sh('ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(D, 'clip.' + a)));
  assert.ok(d > 1.8 && d < 2.4, `${a} dura ${d}`);
}
assert.match(sh('pdftotext', join(D, 'nota.pdf'), '-'), /Otoño en Núñez/);
assert.match(readFileSync(join(D, 'nota.txt'), 'utf8'), /Otoño en Núñez/);
assert.match(sh('file', join(D, 'foto.webp')), /320x240/);
await p.waitForSelector('#novedad:not([hidden])');
assert.equal(await p.innerText('#novedad p'), 'Hay versión nueva: 0.9.0');
assert.equal(await p.evaluate(() => new Promise(r => { window._r = window.responder; window.responder = (n, x) => n === 9999 ? r(x.datos.url) : window._r(n, x); Nativo.pedir(9999, 'novedad', '{}'); })), 'https://github.com/x86_64.apk');
assert.equal(await p.evaluate(() => fetch('https://github.com/').then(r => r.status, () => 'sin red')), 'sin red');   // la interfaz no sale a internet
console.log('Avisa de la versión nueva');
await movil.close();
github.close();
