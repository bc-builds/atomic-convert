// La interfaz tal como corre en Android, con un Kotlin de mentira: prueba el puente, el PDF del móvil y que quepa en la pantalla
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';

const raiz = join(import.meta.dirname, '..'), M = process.env.MUESTRAS ?? mkdtempSync(join(tmpdir(), 'muestras-'));
if (!process.env.MUESTRAS) execFileSync('bash', [join(raiz, 'test/muestras.sh'), M, join(raiz, 'ui/fonts/x')]);
const salida = process.env.SALIDA ?? mkdtempSync(join(tmpdir(), 'movil-')), O = 'https://atomicconvert.invalid';
const archivos = new Map();
let nav, p, elegidos = [];
const apuntar = (ruta, nombre) => { const id = 'a' + archivos.size; archivos.set(id, ruta); return { id, nombre, bytes: statSync(ruta).size }; };
const hacer = {
  estado: () => ({ carpeta: 'Descargas/Atomic Convert', oficina: false }), compartidos: () => [], elegir: () => elegidos.map(n => apuntar(join(M, n), n)),
  novedad: () => ({ version: '9.9.9', url: 'https://github.com/x.apk' }),
  crear: () => { const s = 's' + Math.random().toString(36).slice(2); writeFileSync(join(salida, s), ''); return s; },
  publicar: d => { const f = join(salida, d.nombre); writeFileSync(f, readFileSync(join(salida, d.salida))); return apuntar(f, d.nombre); },
};
before(async () => {
  nav = await chromium.launch(process.env.NAVEGADOR   // un Chrome viejo, como el WebView de los móviles que no se actualizan
    ? { executablePath: process.env.NAVEGADOR, args: ['--no-sandbox', '--headless=new'], headless: false }
    : { executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined });
  p = await nav.newPage({ viewport: { width: 393, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  p.on('console', m => { if (m.type() === 'error') console.log('   consola:', m.text().slice(0, 300)); });
  await p.route('**', r => {
    const u = new URL(r.request().url());
    if (u.origin !== O) return r.abort();
    const f = u.pathname.startsWith('/entrada/') ? archivos.get(u.pathname.slice(9)) : join(raiz, 'dist/ui', u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
    return f && existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404 });
  });
  await p.exposeFunction('_pedir', (que, d) => { try { return { datos: hacer[que](JSON.parse(d)) ?? null }; } catch (e) { return { error: String(e) }; } });
  await p.exposeFunction('_trozo', (s, b) => appendFileSync(join(salida, s), Buffer.from(b, 'base64')));
  await p.addInitScript(() => {
    let cola = Promise.resolve();
    window.Nativo = { pedir: (n, que, d) => { cola = cola.then(async () => window.responder(n, await window._pedir(que, d))); }, trozo: (s, b) => { cola = cola.then(() => window._trozo(s, b)); return true; }, actualizar(u) { window._url = u; }, cancelar() {}, compartir() {}, trabajando() {} };
  });
  await p.goto(O + '/');
  await p.waitForSelector('#carpeta:not([hidden])');
});
after(() => nav.close());
async function convertir(nombres, a) {
  elegidos = nombres;
  const antes = await p.locator('.casilla').count();
  await p.click('#elegir');
  await p.waitForSelector('.ficha .lleno');
  await p.locator(`.ficha input[name=a][value="${a}"]`).evaluate(e => e.click());
  if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, `movil-${a}.png`), fullPage: true });
  await p.locator('.ficha .lleno').evaluate(e => e.click());
  const c = p.locator('.casilla').nth(antes);
  await c.getByText('Quitar', { exact: true }).waitFor({ timeout: 40000 });
  return (await c.locator('.estado').textContent()).trim();
}
const texto = f => execFileSync('pdftotext', ['-layout', join(salida, f), '-'], { encoding: 'utf8' });
test('no se sale por los lados', async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)));
test('foto → webp llega entera', async () => { assert.match(await convertir(['foto.jpg'], 'webp'), /^Guardado/); assert.match(execFileSync('identify', [join(salida, 'foto.webp')], { encoding: 'utf8' }), /640x427/); });
test('foto → bmp (varios trozos) llega entera', async () => { assert.match(await convertir(['foto.jpg'], 'bmp'), /^Guardado/); assert.match(execFileSync('identify', [join(salida, 'foto.bmp')], { encoding: 'utf8' }), /640x427/); });
for (const n of ['doc.docx', 'doc.odt', 'doc.md', 'doc.html', 'doc.epub', 'nota.txt', 'tabla.xlsx', 'tabla.csv'])
  test(`${n} → pdf`, async () => { assert.match(await convertir([n], 'pdf'), /^Guardado/); assert.match(texto(n.replace(/\.\w+$/, '.pdf')), n.startsWith('doc') ? /otoño[^]*Núñez[^]*Café\s+1,20[^]*Segundo/ : n.startsWith('nota') ? /línea con ñ/ : /123\s+Peña/); });
for (const [n, a] of [['doc.pdf', 'jpg'], ['doc.pdf', 'txt'], ['doc.pdf', 'docx'], ['dibujo.svg', 'png'], ['foto.psd', 'png'], ['foto.jpg', 'avif'], ['escaneo.tif', 'pdf'], ['pack.zip', '7z'], ['pack.tar.gz', 'zip'],
  ['letra.ttf', 'woff2'], ['datos.json', 'yaml'], ['datos.xml', 'json'], ['tabla.ods', 'csv'], ['sub.srt', 'vtt'], ['doc.docx', 'epub'], ['doc.epub', 'md']])
  test(`${n} → ${a}`, async () => assert.match(await convertir([n], a), /^Guardado/));
test('jpg más ligero', async () => {
  elegidos = ['foto.jpg'];
  await p.click('#elegir');
  await p.waitForSelector('.ficha .lleno');
  await p.evaluate(() => { const i = document.querySelector('.ficha input[value=jpg]'); i.click(); i.form.tope.value = '0,03'; });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, 'movil-tope.png'), fullPage: true });
  await p.locator('.ficha .lleno').evaluate(e => e.click());
  await p.locator('.casilla').last().getByText('Quitar', { exact: true }).waitFor({ timeout: 40000 });
  assert.ok(statSync(join(salida, 'foto.jpg')).size <= 30000);
});
test('avisa de la versión nueva', async () => {
  assert.equal(await p.innerText('#novedad p'), 'Hay versión nueva: 9.9.9');
  await p.click('#novedad button');
  assert.equal(await p.evaluate(() => window._url), 'https://github.com/x.apk');
});
test('un pptx avisa de que va en el ordenador', async () => { elegidos = ['charla.pptx']; await p.click('#elegir'); await p.waitForSelector('#aviso:not([hidden])'); assert.match(await p.innerText('#aviso'), /solo va en el ordenador/); });
test('sigue sin salirse', async () => { assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, 'movil-fin.png'), fullPage: true }); });
