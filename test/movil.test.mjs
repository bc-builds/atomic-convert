// La interfaz tal como corre en Android, con un Kotlin de mentira: prueba el puente, el PDF del móvil y que quepa en la pantalla
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { buildSync } from 'esbuild';
import { chromium } from 'playwright-core';

const raiz = join(import.meta.dirname, '..'), M = process.env.MUESTRAS ?? mkdtempSync(join(tmpdir(), 'muestras-'));
if (!process.env.MUESTRAS) execFileSync('bash', [join(raiz, 'test/muestras.sh'), M, join(raiz, 'ui/fonts/x')]);
const salida = process.env.SALIDA ?? mkdtempSync(join(tmpdir(), 'movil-')), O = 'https://atomicconvert.invalid';
const archivos = new Map();
const novedades = JSON.parse(readFileSync(join(raiz, 'ui/novedades.json'), 'utf8')), lineas = q => p.locator(q + ' li').allTextContents();
let nav, p, elegidos = [], lista = false, conDatos = true, falla = false, bajadas = 0, instalada = false;
const apuntar = (ruta, nombre) => { const id = 'a' + archivos.size; archivos.set(id, ruta); return { id, nombre, bytes: statSync(ruta).size }; };
const hacer = {
  estado: () => ({ carpeta: 'Descargas/Atomic Convert', oficina: false, usada: true, version: '0.2.0' }), compartidos: () => [], elegir: () => elegidos.map(n => apuntar(join(M, n), n)),
  novedad: () => ({ version: '9.9.9', bytes: 71e6, lista, conDatos, notas: JSON.stringify([{ n: 999, movil: ['Vuela <b>solo</b>'], pc: ['Esto no'] }, { n: 998, pc: ['Ni esto'] }, ...novedades]) }),
  bajar: () => { bajadas++; if (falla) throw Error('No se ha podido bajar'); lista = true; }, actualizar: () => { instalada = lista; },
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
    window.Nativo = { pedir: (n, que, d) => { cola = cola.then(async () => window.responder(n, await window._pedir(que, d))); }, trozo: (s, b) => { cola = cola.then(() => window._trozo(s, b)); return true; }, cancelar() {}, compartir() {}, trabajando() {} };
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
test('cuánto queda, en vídeos de todos los largos', async () => {
  const js = buildSync({ entryPoints: [join(raiz, 'ui/ritmo.ts')], bundle: true, format: 'esm', write: false }).outputFiles[0].text, { Ritmo } = await import('data:text/javascript,' + encodeURIComponent(js));
  const va = (total, t) => { const r = new Ritmo(); for (let s = 0; s <= t; s += .5) r.apuntar(s / total * 100, s * 1000); return r.queda(t * 1000); };
  assert.deepEqual([va(40, 1), va(40, 20), va(40, 35), va(600, 300), va(600, 530), va(9000, 60), va(9000, 1800), va(20000, 7000)], ['', 'Quedan 20 s', 'Casi está', 'Quedan 5 min', 'Queda 1 min', 'Quedan 2 h 29 min', 'Quedan 2 h', 'Quedan 3 h 37 min']);
  const r = new Ritmo(); r.apuntar(0, 0); r.apuntar(50, 10000); assert.equal(r.queda(10000), 'Quedan 10 s'); r.apuntar(5, 11000); assert.equal(r.queda(11000), '');   // si vuelve a empezar, a contar de cero
});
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
test('foto a la mitad', async () => {
  elegidos = ['foto.jpg'];
  await p.click('#elegir');
  await p.waitForSelector('.ficha .lleno');
  await p.evaluate(() => { for (const v of ['[value=jpg]', '[name=medir][value=pct]']) document.querySelector('.ficha input' + v).click(); });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, 'movil-medir.png'), fullPage: true });
  await p.locator('.ficha .lleno').evaluate(e => e.click());
  await p.locator('.casilla').last().getByText('Quitar', { exact: true }).waitFor({ timeout: 40000 });
  assert.match(execFileSync('identify', [join(salida, 'foto.jpg')], { encoding: 'utf8' }), /320x214/);
});
test('dos pdf en uno, comprimir y contraseña', async () => {
  for (const [que, n] of [['juntar', 2], ['cerrar', 1]]) {
    elegidos = ['doc.pdf', 'doc.pdf'].slice(0, n);
    await p.click('#elegir');
    await p.waitForSelector('.ficha .lleno');
    await p.locator(`.ficha input[value="pdf:${que}"]`).evaluate(e => e.click());
    if (que === 'cerrar') await p.fill('.ficha input[name=clave]', 'hola');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.FOTOS) await p.locator('.ficha').screenshot({ path: join(process.env.FOTOS, `movil-pdf-${que}.png`) });
    await p.locator('.ficha .lleno').evaluate(e => e.click());
    await p.locator('.casilla').last().getByText('Quitar', { exact: true }).waitFor({ timeout: 40000 });
    assert.match(await p.locator('.casilla').last().locator('.estado').textContent(), /Guardado/);
  }
  const paginas = (...a) => +/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', a, { encoding: 'utf8' }))[1];
  assert.equal(paginas(join(salida, 'doc y 1 más.pdf')), 2 * paginas(join(M, 'doc.pdf')));
  assert.equal(paginas('-upw', 'hola', join(salida, 'doc con contraseña.pdf')), paginas(join(M, 'doc.pdf')));
});
test('avisa de la versión nueva', async () => {
  assert.equal(await p.innerText('#novedad p'), 'Hay versión nueva: 9.9.9 (71,0 MB)');
  assert.equal(bajadas, 0);   // con datos no baja nada sin permiso
  assert.deepEqual(await lineas('#novedad'), ['Vuela <b>solo</b>']);   // solo lo que aún no tiene, y solo lo del móvil
  falla = true; await p.click('#novedad button'); await p.waitForSelector('#aviso:not([hidden])');
  assert.equal(await p.innerText('#novedad button'), 'Descargar');
  falla = false; await p.click('#novedad button');
  await p.getByText('Versión 9.9.9 lista.', { exact: true }).waitFor();
  await p.click('#novedad button:has-text("Instalar")');
  await p.waitForTimeout(200); assert.ok(instalada);
  lista = conDatos = false; bajadas = 0; await p.reload();   // con wifi, sola
  await p.click('#version button'); await p.getByText('Versión 9.9.9 lista.', { exact: true }).waitFor(); assert.equal(bajadas, 1);
  assert.match(await p.innerText('#version'), /^Versión 0\.2\.0\. /);
});
test('novedades: una vez tras actualizar, y nunca recién instalada', async () => {
  const cargar = async () => { await p.reload(); await p.waitForSelector('#novedad:not([hidden])'); };
  assert.deepEqual(await lineas('#nuevo'), novedades.slice(0, 3).flatMap(x => x.movil ?? []));
  if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, 'movil-novedades.png') });
  await cargar(); assert.ok(await p.isVisible('#nuevo'));   // hasta que no se le da a Vale, sigue
  await p.click('#nuevo button'); assert.ok(!await p.isVisible('#nuevo'));
  await cargar(); assert.ok(!await p.isVisible('#nuevo'));
  await p.evaluate(() => { localStorage.novedades = 0; }); await cargar(); assert.ok(await p.isVisible('#nuevo'));
  await p.evaluate(() => localStorage.clear()); hacer.estado = () => ({ carpeta: 'Descargas/Atomic Convert', oficina: false, usada: false, version: '0.2.0' });
  await cargar(); assert.ok(!await p.isVisible('#nuevo'));
});
test('un pptx avisa de que va en el ordenador', async () => { elegidos = ['charla.pptx']; await p.click('#elegir'); await p.waitForSelector('#aviso:not([hidden])'); assert.match(await p.innerText('#aviso'), /solo va en el ordenador/); });
test('sigue sin salirse', async () => { assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, 'movil-fin.png'), fullPage: true }); });
