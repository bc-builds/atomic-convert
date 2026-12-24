// Abre la app de verdad y convierte cada muestra a todo lo que ofrece. Las muestras y las comprobaciones salen de programas ajenos.
// PARTE=1/3 reparte el trabajo · SIN_OFICINA=1 prueba como si no hubiera LibreOffice
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { _electron } from 'playwright-core';

const raiz = join(import.meta.dirname, '..'), M = process.env.MUESTRAS ?? mkdtempSync(join(tmpdir(), 'muestras-'));
if (!process.env.MUESTRAS) execFileSync('bash', [join(raiz, 'test/muestras.sh'), M, join(raiz, 'ui/fonts/x')]);
const [parte, partes] = (process.env.PARTE ?? '1/1').split('/').map(Number);
const salida = process.env.SALIDA ?? mkdtempSync(join(tmpdir(), 'salida-'));
let app, p;
before(async () => {
  app = await _electron.launch({ args: [raiz, '--no-sandbox'], env: { ...process.env, ATOMIC_CONVERT_CARPETA: salida, ATOMIC_CONVERT_DATOS: mkdtempSync(join(tmpdir(), 'datos-')),
    ...(process.env.SIN_OFICINA && { ATOMIC_CONVERT_SIN_OFICINA: '1' }) } });
  p = await app.firstWindow();
  p.on('console', m => { if (m.type() === 'error') console.log('   consola:', m.text().slice(0, 300)); });
  await p.waitForSelector('#carpeta:not([hidden])');
});
after(() => app.close());

const sh = (...a) => execFileSync(a[0], a.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const codecs = f => sh('ffprobe', '-v', 'error', '-show_entries', 'stream=codec_name:format=duration', '-of', 'csv=p=0', f);
const dos = f => { const d = parseFloat(codecs(f).trim().split('\n').at(-1)); assert.ok(d > (/anim/.test(f) ? .5 : 1.8) && d < 2.4, `dura ${d}`); };
const zip = f => sh('unzip', '-l', f);
const texto = (f, s) => assert.match(f, s);
const COMPRUEBA = {
  mp4: dos, mov: dos, mkv: dos, webm: dos, avi: dos, mp3: dos, m4a: dos, wav: dos, flac: dos, ogg: dos, opus: dos, aiff: dos,
  ...Object.fromEntries(['jpg', 'png', 'webp', 'gif', 'tiff', 'bmp', 'ico'].map(e => [e, f => texto(sh('identify', f), /\d+x\d+/)])),
  avif: f => texto(sh('file', f), /AVIF/), jxl: f => texto(sh('file', f), /JPEG XL/),
  pdf: f => { texto(sh('pdfinfo', f), /Pages:\s+[1-9]/); },
  docx: f => texto(sh('pandoc', f, '-t', 'plain'), /\w/), odt: f => texto(sh('pandoc', f, '-t', 'plain'), /\w/), epub: f => texto(sh('pandoc', f, '-t', 'plain'), /\w/),
  html: f => texto(sh('pandoc', f, '-t', 'plain'), /\w/), md: f => texto(readFileSync(f, 'utf8'), /\w/), txt: f => texto(readFileSync(f, 'utf8'), /\w/), rtf: f => texto(readFileSync(f, 'latin1'), /^\{\\rtf/),
  xlsx: f => texto(zip(f), /sheet1/), ods: f => texto(zip(f), /content\.xml/), csv: f => texto(readFileSync(f, 'utf8'), /,/), tsv: f => texto(readFileSync(f, 'utf8'), /\t/),
  json: f => JSON.parse(readFileSync(f, 'utf8')), yaml: f => sh('python3', '-c', 'import sys,yaml;yaml.safe_load(open(sys.argv[1]))', f), xml: f => sh('python3', '-c', 'import sys,xml.dom.minidom as m;m.parse(sys.argv[1])', f),
  pptx: f => texto(zip(f), /slide1/), odp: f => texto(zip(f), /content\.xml/),
  srt: f => texto(readFileSync(f, 'utf8'), /00:01:03,040 --> 00:01:04,000\nLínea 1\nLínea 2/), vtt: f => texto(readFileSync(f, 'utf8'), /^WEBVTT[^]*00:01:03\.040 -->[^]*Línea 1/), ass: f => texto(readFileSync(f, 'utf8'), /0:01:03\.04,0:01:04\.00.*Línea 1\\NLínea 2/),
  zip: f => texto(sh('python3', '-c', 'import sys,zipfile;print(zipfile.ZipFile(sys.argv[1]).namelist())', f), /cosas\/año\.txt/), '7z': f => texto(sh('file', f), /7-zip/),
  tar: f => texto(sh('tar', '--quoting-style=literal', '-tf', f), /cosas\/año\.txt/), 'tar.gz': f => texto(sh('tar', '--quoting-style=literal', '-tzf', f), /cosas\/año\.txt/),
  ttf: f => sh('fc-scan', f), woff: f => texto(sh('file', f), /Web Open Font/), woff2: f => texto(sh('file', f), /Web Open Font.*2/),
};
const pulsar = q => p.locator(q).first().evaluate(e => e.click());
async function soltar(...nombres) {
  for (const q of await p.locator('.ficha .quitar').all()) await q.evaluate(e => e.click());
  await p.locator('#aviso').evaluate(e => { e.hidden = true; });
  await p.setInputFiles('#archivos', nombres.map(n => join(M, n)));
  await p.waitForSelector('.ficha form .lleno, #aviso:not([hidden])', { timeout: 5000 });
}
async function convertir(nombres, a, calidad = 'media', mb = '') {
  await soltar(...nombres);
  await pulsar(`.ficha input[name=a][value="${a}"]`);
  await pulsar(`.ficha input[name=calidad][value=${calidad}]`);
  if (mb) await p.locator('.ficha input[name=tope]').evaluate((e, x) => { e.value = x; }, mb);
  const antes = await p.locator('.casilla').count();
  await pulsar('.ficha .lleno');
  const c = p.locator('.casilla').nth(antes);
  await c.getByText('Quitar', { exact: true }).waitFor({ timeout: 40000 });
  return (await c.locator('.estado').textContent()).trim();
}
const nuevos = previos => readdirSync(salida, { recursive: true }).filter(x => !previos.has(x) && statSync(join(salida, x)).isFile()).map(x => join(salida, x));

const malos = /^(roto|vacio|secreto|mudo|mentira|cmyk|portada)/;
const muestras = readdirSync(M).filter(n => new RegExp(process.env.SOLO ?? '').test(n) && !malos.test(n) && statSync(join(M, n)).isFile());
for (const n of muestras.filter((_, i) => i % partes === parte - 1)) {
  test(n, async t => {
    await soltar(n);
    if (!await p.locator('.ficha').count()) { t.diagnostic(await p.innerText('#aviso')); assert.ok(process.env.SIN_OFICINA, 'no ofrece nada'); return; }
    const formatos = await p.locator('.ficha input[name=a]').evaluateAll(x => x.filter(i => !/ligero/.test(i.nextSibling.textContent)).map(i => i.value));
    await pulsar('.ficha .quitar');
    for (const a of formatos) await t.test('→ ' + a, async () => {
      const previos = new Set(readdirSync(salida, { recursive: true }));
      const estado = await convertir([n], a);
      assert.match(estado, /^Guardado/, estado);
      const f = nuevos(previos);
      assert.ok(f.length, 'no hay archivo');
      for (const x of f) COMPRUEBA[a](x);
    });
  });
}
if (parte === 2) {
  const cabe = (n, a, mb, ademas = () => {}) => test(`${n} → ${a} en ${mb} MB`, async () => {
    const x = new Set(readdirSync(salida, { recursive: true }));
    assert.match(await convertir([n], a, 'tope', mb), /^Guardado/);
    const f = nuevos(x), b = statSync(f[0]).size, max = parseFloat(mb.replace(',', '.')) * 1e6;
    assert.equal(f.length, 1);
    assert.ok(b <= max, `ocupa ${b}`);
    COMPRUEBA[a](f[0]); ademas(f[0], b / max);
  });
  const llena = (f, k) => assert.ok(k > .6, `solo aprovecha el ${Math.round(k * 100)} %`);
  for (const a of ['mp4', 'mov', 'mkv', 'webm']) cabe('clip.mp4', a, '0,05', llena);
  cabe('clip.mp4', 'avi', '0,1', llena);
  for (const a of ['mp3', 'm4a', 'opus', 'ogg']) cabe('son.wav', a, '0,03', a === 'mp3' || a === 'm4a' ? llena : undefined);
  cabe('son.mp3', 'mp3', '0,01'); cabe('clip.mp4', 'gif', '0,1');
  for (const a of ['jpg', 'webp', 'avif', 'jxl']) cabe('foto.jpg', a, '0,02', llena);
  cabe('foto.jpg', 'jpg', '0,003'); cabe('anim.gif', 'webp', '0,01');
  test('un vídeo que no cabe lo explica', async () => assert.match(await convertir(['clip.mp4'], 'mp4', 'tope', '0,01'), /^Dura demasiado para 0,01 MB\. Prueba con 0,0\d+ MB o más/));
  test('si ya pesa menos no lo toca', async () => { await soltar('foto.jpg'); await pulsar('.ficha input[name=a][value=jpg]'); await pulsar('.ficha .lleno'); assert.match(await p.innerText('#aviso'), /Ya pesa menos de 1 MB/); });
}
if (parte === 1) {
  const falla = (n, a, que) => test(`${n} → ${a}: lo explica`, async () => { const previos = new Set(readdirSync(salida, { recursive: true })); assert.match(await convertir([n], a), que); assert.deepEqual(nuevos(previos), []); });
  falla('roto.docx', 'pdf', /dañado/); falla('roto.png', 'jpg', /dañada/); falla('roto.mp4', 'mp3', /dañado/); falla('roto.pdf', 'txt', /dañado/); falla('roto.zip', '7z', /dañado/);
  falla('vacio.jpg', 'png', /vacío/); falla('secreto.zip', '7z', /contraseña/); falla('mudo.mp4', 'mp3', /no tiene sonido/);
  test('un .png que es un JPG', async () => assert.match(await convertir(['mentira.png'], 'webp'), /^Guardado/));
  test('CMYK → png queda en RGB', async () => { const x = new Set(readdirSync(salida, { recursive: true })); await convertir(['cmyk.jpg'], 'png'); assert.match(sh('identify', nuevos(x)[0]), /sRGB/); });
  test('varias imágenes en un PDF', async () => { const x = new Set(readdirSync(salida, { recursive: true })); await convertir(['foto.jpg', 'alfa.png', 'dibujo.svg'], 'pdf'); const f = nuevos(x); assert.equal(f.length, 1); assert.match(sh('pdfinfo', f[0]), /Pages:\s+3/); });
  test('mp4 → mkv en alta copia sin recomprimir', async () => { const x = new Set(readdirSync(salida, { recursive: true })); await convertir(['clip.mp4'], 'mkv', 'alta'); const h = f => sh('ffmpeg', '-v', 'error', '-i', f, '-map', '0:v', '-f', 'md5', '-'); assert.equal(h(nuevos(x)[0]), h(join(M, 'clip.mp4'))); });
  test('la carátula del mp3 pasa a flac', async () => { const x = new Set(readdirSync(salida, { recursive: true })); await convertir(['son.mp3'], 'flac'); assert.match(codecs(nuevos(x)[0]), /flac[^]*mjpeg/); });
  test('ttf → woff y woff2 conserva las tablas', async () => {
    const tablas = f => sh('python3', '-c', "import sys;from fontTools.ttLib import TTFont as T;f=T(sys.argv[1]);print(sorted(t for t in f.keys()),f['name'].getDebugName(1),f['GSUB'].table.LookupList.LookupCount)", f);
    for (const a of ['woff', 'woff2']) { const x = new Set(readdirSync(salida, { recursive: true })); await convertir(['letra.ttf'], a); assert.equal(tablas(nuevos(x)[0]).replace("'DSIG', ", ''), tablas(join(M, 'letra.ttf')).replace("'DSIG', ", '')); }
  });
}
