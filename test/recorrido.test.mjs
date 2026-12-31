// Abre la app de verdad y convierte cada muestra a todo lo que ofrece. Las muestras y las comprobaciones salen de programas ajenos.
// PARTE=1/3 reparte el trabajo · SIN_OFICINA=1 prueba como si no hubiera LibreOffice
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { _electron } from 'playwright-core';
import { hacerPdf } from './pdf.mjs';

const raiz = join(import.meta.dirname, '..'), M = process.env.MUESTRAS ?? mkdtempSync(join(tmpdir(), 'muestras-'));
if (!process.env.MUESTRAS) execFileSync('bash', [join(raiz, 'test/muestras.sh'), M, join(raiz, 'ui/fonts/x')]);
const [parte, partes] = (process.env.PARTE ?? '1/1').split('/').map(Number);
const salida = process.env.SALIDA ?? mkdtempSync(join(tmpdir(), 'salida-'));
let app, p;
// hace de Atomic Player: apunta lo que le llega
const player = join(mkdtempSync(join(tmpdir(), 'player-')), 'player');
writeFileSync(player, `#!/bin/sh\nprintf %s "$1" > "${player}.txt"\n`);
chmodSync(player, 0o755);
before(async () => {
  app = await _electron.launch({ args: [raiz, '--no-sandbox'], env: { ...process.env, ATOMIC_PLAYER_EXE: player, ATOMIC_CONVERT_CARPETA: salida, ATOMIC_CONVERT_DATOS: mkdtempSync(join(tmpdir(), 'datos-')),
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
async function convertir(nombres, a, calidad = 'media', mb = '', desde = '', hasta = '') {
  await soltar(...nombres);
  if (desde || hasta) await p.evaluate(([d, h]) => { const [x, y] = document.querySelectorAll('.tiempos input'); x.value = d; y.value = h; y.dispatchEvent(new Event('input')); }, [desde, hasta]);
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
const muestras = readdirSync(M).filter(n => new RegExp(process.env.SOLO ?? '').test(n) && !malos.test(n) && !['clip-movil.mp4', 'girada.jpg'].includes(n) && !n.startsWith('zz-') && statSync(join(M, n)).isFile());
for (const n of muestras.filter((_, i) => i % partes === parte - 1)) {
  test(n, async t => {
    await soltar(n);
    if (!await p.locator('.ficha').count()) { t.diagnostic(await p.innerText('#aviso')); assert.ok(process.env.SIN_OFICINA, 'no ofrece nada'); return; }
    const formatos = await p.locator('.ficha input[name=a]').evaluateAll(x => x.filter(i => !i.value.startsWith('pdf:') && !/ligero|recortado|pequeño/.test(i.nextSibling.textContent)).map(i => i.value));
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
  test('los vídeos y audios se abren en Atomic Player', async () => {
    const x = new Set(readdirSync(salida, { recursive: true }));
    await convertir(['clip.mp4'], 'mp3');
    await p.locator('.casilla').last().getByText('Oír en Player').evaluate(e => e.click());
    while (!existsSync(player + '.txt') || !statSync(player + '.txt').size) await new Promise(r => setTimeout(r, 50));
    assert.equal(readFileSync(player + '.txt', 'utf8'), nuevos(x)[0]);
    await convertir(['foto.jpg'], 'png');
    assert.equal(await p.locator('.casilla').last().getByText('en Player').count(), 0);
  });
  const cabe = (n, a, mb, ademas = () => {}) => test(`${n} → ${a} en ${mb} MB`, async () => {
    const x = new Set(readdirSync(salida, { recursive: true }));
    assert.match(await convertir([n], a, 'tope', mb), /^Guardado/);
    const f = nuevos(x), b = statSync(f[0]).size, max = parseFloat(mb.replace(',', '.')) * 1e6;
    assert.equal(f.length, 1);
    assert.ok(b <= max, `ocupa ${b}`);
    COMPRUEBA[a](f[0]); ademas(f[0], b / max);
  });
  // velocidad variable, como graban los móviles
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(M, 'clip.mp4'), '-vf', "select='gt(mod(n,3),0)',setpts=PTS+0.004*random(2)/TB", '-fps_mode', 'vfr', '-c:v', 'libx264', '-c:a', 'copy', join(M, 'clip-movil.mp4')]);
  const llena = (f, k) => assert.ok(k > .6, `solo aprovecha el ${Math.round(k * 100)} %`);
  for (const a of ['mp4', 'mov', 'mkv', 'webm']) { cabe('clip.mp4', a, '0,05', llena); cabe('clip-movil.mp4', a, '0,05'); }
  cabe('clip.mp4', 'avi', '0,1', llena);
  for (const a of ['mp3', 'm4a', 'opus', 'ogg']) cabe('son.wav', a, '0,03', a === 'mp3' || a === 'm4a' ? llena : undefined);
  cabe('son.mp3', 'mp3', '0,01'); cabe('clip.mp4', 'gif', '0,1');
  for (const a of ['jpg', 'webp', 'avif', 'jxl']) cabe('foto.jpg', a, '0,02', llena);
  cabe('foto.jpg', 'jpg', '0,003'); cabe('anim.gif', 'webp', '0,01');
  test('un vídeo que no cabe lo explica', async () => assert.match(await convertir(['clip.mp4'], 'mp4', 'tope', '0,01'), /^Dura demasiado para 0,01 MB\. Prueba con 0,0\d+ MB o más/));
  test('si ya pesa menos no lo toca', async () => { await soltar('foto.jpg'); await pulsar('.ficha input[name=a][value=jpg]'); await pulsar('.ficha .lleno'); assert.match(await p.innerText('#aviso'), /Ya pesa menos de 1 MB/); });
}
if (parte === 3) {
  test('dice cuánto queda y llena la barra de tareas', async () => {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=40', '-f', 'lavfi', '-i', 'sine=d=40', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', join(M, 'zz-rato.mp4')]);
    await app.evaluate(({ BrowserWindow }) => { const v = BrowserWindow.getAllWindows()[0], de = v.setProgressBar.bind(v); globalThis.barra = []; v.setProgressBar = (x, o) => { globalThis.barra.push([x, o?.mode]); de(x, o); }; });
    await soltar('zz-rato.mp4');
    await pulsar('.ficha input[name=a][value=webm]'); await pulsar('.ficha input[name=calidad][value=media]');
    const n = await p.locator('.casilla').count();
    await pulsar('.ficha .lleno');
    await soltar('foto.jpg'); await pulsar('.ficha input[name=a][value=png]'); await pulsar('.ficha .lleno');   // y otra detrás, en cola
    const c = p.locator('.casilla').nth(n);
    await c.locator('.resta:not(:empty)').waitFor({ timeout: 30000 });
    assert.match(await c.locator('.resta').textContent(), /^(Quedan \d+ (s|min)|Queda 1 min|Casi está)$/);
    if (process.env.FOTOS) await c.screenshot({ path: join(process.env.FOTOS, 'resta.png') });
    // lo que dice se parece a lo que luego tarda
    const [ms, dice] = [Date.now(), await c.locator('.resta').textContent()];
    await p.locator('.casilla').nth(n + 1).getByText('Quitar', { exact: true }).waitFor({ timeout: 120000 });
    console.log(`   ${dice} → tardó ${Math.round((Date.now() - ms) / 1000)} s`);
    assert.equal(await c.locator('.resta').textContent(), '');
    const b = await app.evaluate(() => globalThis.barra), van = b.filter(x => x[1] === 'normal').map(x => x[0]);
    assert.equal(b[0][1], 'indeterminate'); assert.deepEqual(b.at(-1), [-1, 'none']);
    assert.ok(van.length > 5 && van.every((x, i) => x > 0 && x <= 1 && (!i || x >= van[i - 1] - 0.01)), JSON.stringify(van));   // al ponerse otra en cola baja una pizca
  });
  const dura = f => parseFloat(sh('ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f));
  const corta = (n, a, q, [desde, hasta], espera, ademas = () => {}, mb = '') => test(`${n} → ${a} de ${desde || 0} a ${hasta || 'fin'} (${q})`, async () => {
    const x = new Set(readdirSync(salida, { recursive: true }));
    assert.match(await convertir([n], a, q, mb, desde, hasta), /^Guardado/);
    const f = nuevos(x);
    assert.equal(f.length, 1);
    assert.ok(Math.abs(dura(f[0]) - espera) < .12, `dura ${dura(f[0])}, no ${espera}`);
    ademas(f[0]);
  });
  // el primer fotograma es el que se pidió, no el fotograma clave de antes
  const empieza = s => f => {
    const psnr = t => parseFloat(/average:([\d.]+|inf)/.exec(spawnSync('ffmpeg', ['-i', f, '-ss', String(t), '-i', join(M, 'clip.mp4'), '-frames:v', '1', '-lavfi', '[0:v]setpts=0[a];[1:v]setpts=0[b];[a][b]psnr', '-f', 'null', '-'], { encoding: 'utf8' }).stderr)[1].replace('inf', '99'));
    assert.ok(psnr(s) > psnr(s - .2) + 3 && psnr(s) > psnr(s + .2) + 3, `empieza en otro sitio: ${psnr(s - .2)} ${psnr(s)} ${psnr(s + .2)}`);
  };
  corta('clip.mp4', 'mp4', 'alta', ['0:00,6', '0:01,6'], 1, empieza(.6));
  corta('clip.mp4', 'mkv', 'alta', ['0,6', '1.6'], 1, empieza(.6)); corta('clip.mp4', 'mov', 'media', ['1', ''], 1); corta('clip.mp4', 'webm', 'media', ['', '0:01'], 1);
  corta('clip.mp4', 'gif', 'media', ['0,5', '1,5'], 1); corta('clip.mp4', 'mp3', 'alta', ['0,5', '1,5'], 1); corta('clip.mp4', 'm4a', 'alta', ['0,5', '1,5'], 1);
  corta('clip.mp4', 'mp4', 'tope', ['0,5', '1,5'], 1, f => assert.ok(statSync(f).size <= 30000 && statSync(f).size > 15000, String(statSync(f).size)), '0,03');
  corta('son.wav', 'wav', 'alta', ['0,5', '1,25'], .75); corta('son.mp3', 'mp3', 'alta', ['0,5', '1,5'], 1); corta('son.wav', 'flac', 'alta', ['0,5', '9:00'], 1.5); corta('son.wav', 'opus', 'media', ['0,5', '1,5'], 1);
  test('recortes imposibles', async () => {
    const probar = async (d, h) => { await soltar('clip.mp4'); await p.evaluate(([d, h]) => { const [x, y] = document.querySelectorAll('.tiempos input'); x.value = d; y.value = h; y.dispatchEvent(new Event('input')); }, [d, h]); await pulsar('.ficha .lleno'); return p.innerText('#aviso'); };
    assert.match(await probar('1:2:x', ''), /No entiendo ese tiempo/);
    assert.match(await probar('5', '3'), /tiene que ir después/);
    assert.match(await convertir(['clip.mp4'], 'mp3', 'alta', '', '1:00'), /Solo dura 0:02/);
    await soltar('son.wav'); await pulsar('.ficha input[name=a][value=wav]'); await pulsar('.ficha .lleno');
    assert.match(await p.innerText('#aviso'), /Abre «Recortar»/);
  });
  test('el reproductor deja elegir el trozo', async () => {
    for (const [n, q] of [['clip.mp4', 'video'], ['son.mp3', 'audio']]) {
      await soltar(n);
      await pulsar('.recortar summary');
      await p.waitForSelector(`.recortar ${q}:not([hidden])`, { timeout: 10000 });
      const ir = t => p.locator(`.recortar ${q}`).evaluate((m, t) => new Promise(r => { m.onseeked = () => r(); m.currentTime = t; }), t);
      await ir(1.2); await p.click('text=Hasta aquí'); await ir(.4); await p.click('text=Desde aquí');
      assert.equal(await p.innerText('.recortar summary'), 'Recortar: de 0:00,4 a 0:01,2');
      if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, `recortar-${q}.png`), fullPage: true });
      await p.click(q === 'video' ? 'text=Ver el trozo' : 'text=Oír el trozo');
      await p.waitForFunction(q => { const m = document.querySelector('.recortar ' + q); return m.paused && m.currentTime >= 1.2; }, q, { timeout: 8000 });
      await p.click('text=Entero'); assert.equal(await p.innerText('.recortar summary'), 'Recortar');
    }
  });
}
if (parte === 4) {
  const mide = f => sh('identify', '-format', '%wx%h ', f).trim().split(' ');
  const encoge = (ns, a, [que, n], espera, { q = 'alta', mb, ademas = () => {} } = {}) => test(`${ns} → ${a} con ${que} ${n}`, async () => {
    const x = new Set(readdirSync(salida, { recursive: true })), antes = await p.locator('.casilla').count();
    await soltar(...[ns].flat());
    await pulsar(`.ficha input[name=a][value="${a}"]`); await pulsar(`.ficha input[name=medir][value=${que}]`);
    await p.fill('.ficha input[name=cuanto]', String(n));
    if (a !== 'png' && a !== 'pdf' && a !== 'gif') await pulsar(`.ficha input[name=calidad][value=${mb ? 'tope' : q}]`);
    if (mb) await p.fill('.ficha input[name=tope]', mb);
    await pulsar('.ficha .lleno');
    for (let i = 0; i < (a === 'pdf' ? 1 : [ns].flat().length); i++) await p.locator('.casilla').nth(antes + i).getByText('Quitar', { exact: true }).waitFor({ timeout: 40000 });
    const f = nuevos(x).sort();
    if (a !== 'pdf') assert.deepEqual(f.map(y => mide(y)[0]), [espera].flat());
    await ademas(f, (await p.locator('.casilla .estado').last().textContent()).trim());
  });
  const pesa = n => statSync(join(M, n)).size;
  execFileSync('convert', [join(M, 'foto.jpg'), '-resize', '300x200!', join(M, 'girada.jpg')]);
  sh('python3', '-c', "import sys;b=open(sys.argv[1],'rb').read();e=b'Exif\\0\\0MM\\0*\\0\\0\\0\\x08\\0\\x01\\x01\\x12\\0\\x03\\0\\0\\0\\x01\\0\\x06\\0\\0\\0\\0\\0\\0';open(sys.argv[1],'wb').write(b[:2]+b'\\xff\\xe1'+(len(e)+2).to_bytes(2,'big')+e+b[2:])", join(M, 'girada.jpg'));
  encoge('foto.jpg', 'jpg', ['ancho', 320], '320x214', { ademas: (f, e) => { assert.ok(statSync(f[0]).size < pesa('foto.jpg')); assert.match(e, /320\s×\s214$/); } });
  encoge('foto.jpg', 'webp', ['pct', 50], '320x214'); encoge('foto.jpg', 'avif', ['pct', 25], '160x107'); encoge('foto.jpg', 'png', ['largo', 100], '100x67');
  encoge('foto.jpg', 'jpg', ['ancho', 1920], '640x427', { ademas: (f, e) => { assert.ok(readFileSync(f[0]).equals(readFileSync(join(M, 'foto.jpg')))); assert.match(e, /ya medía 640\s×\s427, va tal cual$/); } });
  encoge('foto.jpg', 'webp', ['ancho', 1920], '640x427');
  encoge('foto.jpg', 'jpg', ['ancho', 500], '500x334', { mb: '0,03', ademas: f => assert.ok(statSync(f[0]).size <= 30000) });
  encoge('girada.jpg', 'jpg', ['ancho', 100], '100x150', { ademas: f => assert.doesNotMatch(sh('identify', '-format', '%[orientation]', f[0]), /RightTop/) });   // de móvil: el ancho es el que se ve
  encoge(['foto.jpg', 'girada.jpg'], 'jpg', ['largo', 150], ['150x100', '100x150']);
  encoge('alfa.png', 'png', ['pct', 50], sh('identify', '-format', '%w %h', join(M, 'alfa.png')).split(' ').map(x => Math.round(x / 2)).join('x'), { ademas: f => assert.match(sh('identify', '-format', '%A', f[0]), /True|Blend/) });
  encoge('dibujo.svg', 'png', ['ancho', 3000], '3000x1500');
  encoge('anim.gif', 'gif', ['pct', 50], sh('identify', '-format', '%w %h', join(M, 'anim.gif[0]')).split(' ').map(x => Math.round(x / 2)).join('x'), { ademas: f => {
    assert.equal(mide(f[0]).length, mide(join(M, 'anim.gif')).length); assert.ok(statSync(f[0]).size < pesa('anim.gif'), `${statSync(f[0]).size} de ${pesa('anim.gif')}`); } });
  encoge(['foto.jpg', 'alfa.png'], 'pdf', ['ancho', 100], '', { ademas: f => { assert.equal(f.length, 1); assert.deepEqual(sh('pdfimages', '-list', f[0]).trim().split('\n').slice(2).map(l => l.trim().split(/\s+/)[3]), ['100', '100']); } });
  test('tamaños imposibles', async () => {
    await soltar('alfa.png'); await pulsar('.ficha input[name=a][value=png]'); await pulsar('.ficha .lleno');
    assert.match(await p.innerText('#aviso'), /Elige en «Tamaño»/);
    await pulsar('.ficha input[name=medir][value=pct]'); assert.equal(await p.inputValue('.ficha input[name=cuanto]'), '50');
    await p.fill('.ficha input[name=cuanto]', '100'); await pulsar('.ficha .lleno');
    assert.match(await p.innerText('#aviso'), /entre 1 y 99/);
    await pulsar('.ficha input[name=medir][value=largo]'); assert.equal(await p.inputValue('.ficha input[name=cuanto]'), '1920');
    if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, 'medir.png'), fullPage: true });
    await pulsar('.ficha input[name=medir][value=ancho]'); await pulsar('.ficha input[name=a][value=pdf]'); assert.ok(await p.isVisible('.ficha input[name=cuanto]'));
  });
}
if (parte === 1) {
  execFileSync('convert', [join(M, 'foto.jpg'), '-resize', '3000x2000!', '-attenuate', '.3', '+noise', 'Gaussian', '-quality', '95', join(M, 'zz-grande.jpg')]);
  hacerPdf(join(M, 'zz-cinco.pdf'), 5, { w: 3000, h: 2000, jpg: readFileSync(join(M, 'zz-grande.jpg')) });
  hacerPdf(join(M, 'zz-dos.pdf'), 2, null, 'OTRO');
  const palabras = (f, ...a) => sh('pdftotext', ...a, f, '-').match(/(SECRETO|OTRO)\d/g) ?? [], C5 = 'zz-cinco.pdf', D2 = 'zz-dos.pdf';
  /** Todo lo que lleva dentro, aunque no se vea: se descomprime cada trozo */
  const dentro = f => JSON.parse(sh('python3', '-c', `import re,sys,zlib,json
b=open(sys.argv[1],'rb').read();t=b
for m in re.finditer(rb'stream\\r?\\n',b):
    try:t+=zlib.decompressobj().decompress(b[m.end():])
    except Exception:pass
print(json.dumps(sorted({x.decode() for x in re.findall(rb'SECRETO\\d|INDICE',t)})))`, f));
  async function hacer(ns, que, { hojas, modo, clave, apretar } = {}) {
    const x = new Set(readdirSync(salida, { recursive: true })), antes = await p.locator('.casilla').count();
    await soltar(...[ns].flat());
    await pulsar(`.ficha input[name=a][value="pdf:${que}"]`);
    if (hojas != null) await p.fill('.ficha input[name=hojas]', hojas);
    if (clave != null) await p.fill('.ficha input[name=clave]', clave);
    if (modo) await pulsar(`.ficha input[name=modo][value=${modo}]`);
    if (apretar) await pulsar(`.ficha input[name=apretar][value=${apretar}]`);
    if (process.env.FOTOS) await p.locator('.ficha').screenshot({ path: join(process.env.FOTOS, `pdf-${que}.png`) });
    await pulsar('.ficha .lleno');
    if (await p.locator('.ficha').count()) return { estado: await p.innerText('#aviso'), f: [] };
    await p.locator('.casilla').nth(antes).getByText('Quitar', { exact: true }).waitFor({ timeout: 40000 });
    return { estado: (await p.locator('.casilla').nth(antes).locator('.estado').textContent()).trim(), f: nuevos(x).sort() };
  }
  const bien = (n, ns, que, op, ver) => test('pdf: ' + n, async () => { const r = await hacer(ns, que, op); assert.match(r.estado, /^Guardado/, r.estado); await ver(r.f, r.estado); });
  const mal = (n, ns, que, op, dice) => test('pdf: ' + n, async () => { const r = await hacer(ns, que, op); assert.match(r.estado, dice); assert.equal(r.f.length, 0); });
  bien('juntar', [C5, D2], 'juntar', {}, f => { assert.equal(f.length, 1); assert.match(f[0], /zz-cinco y 1 más\.pdf$/); assert.deepEqual(palabras(f[0]), ['SECRETO1', 'SECRETO2', 'SECRETO3', 'SECRETO4', 'SECRETO5', 'OTRO1', 'OTRO2']); });
  test('pdf: juntar en otro orden', async () => {
    const x = new Set(readdirSync(salida, { recursive: true })), antes = await p.locator('.casilla').count();
    await soltar(C5, D2, 'doc.pdf'); await pulsar('.ficha input[name=a][value="pdf:juntar"]');
    await p.click(`.orden button[aria-label="Subir ${D2}"]`);
    assert.deepEqual(await p.locator('.orden span').allTextContents(), ['1. ' + D2, '2. ' + C5, '3. doc.pdf']);
    if (process.env.FOTOS) await p.locator('.ficha').screenshot({ path: join(process.env.FOTOS, 'pdf-orden.png') });
    await pulsar('.ficha .lleno'); await p.locator('.casilla').nth(antes).getByText('Quitar', { exact: true }).waitFor({ timeout: 40000 });
    assert.deepEqual(palabras(nuevos(x)[0]).slice(0, 3), ['OTRO1', 'OTRO2', 'SECRETO1']);
  });
  bien('sacar páginas no deja nada de las otras', C5, 'paginas', { hojas: '3, 1', modo: 'solo' }, f => { assert.deepEqual(palabras(f[0]), ['SECRETO3', 'SECRETO1']); assert.deepEqual(dentro(f[0]), ['SECRETO1', 'SECRETO3']); });
  bien('quitar páginas', C5, 'paginas', { hojas: '2-3', modo: 'quitar' }, f => { assert.deepEqual(palabras(f[0]), ['SECRETO1', 'SECRETO4', 'SECRETO5']); assert.deepEqual(dentro(f[0]), ['SECRETO1', 'SECRETO4', 'SECRETO5']); });
  bien('un PDF por página', C5, 'paginas', { hojas: '', modo: 'sueltas' }, (f, e) => { assert.match(e, /5 PDF/); f = f.filter(x => x.endsWith('.pdf')); assert.deepEqual(f.map(x => dentro(x)), [1, 2, 3, 4, 5].map(i => ['SECRETO' + i])); });
  bien('sueltas y salteadas', C5, 'paginas', { hojas: '5, 2', modo: 'sueltas' }, f => { f = f.filter(x => x.endsWith('.pdf')); assert.deepEqual(f.map(x => dentro(x)), [['SECRETO5'], ['SECRETO2']]); });
  bien('de la 4 al final', C5, 'paginas', { hojas: '4-' }, f => assert.deepEqual(palabras(f[0]), ['SECRETO4', 'SECRETO5']));
  mal('páginas que no hay', C5, 'paginas', { hojas: '4-9' }, /Solo tiene 5 páginas/); mal('páginas sin sentido', C5, 'paginas', { hojas: '5-2' }, /No entiendo esas páginas/);
  mal('sin decir páginas', C5, 'paginas', { hojas: '' }, /Escribe qué páginas/); mal('quitarlas todas', C5, 'paginas', { hojas: '1-', modo: 'quitar' }, /no quedaría ninguna/);
  const pesos = {};
  for (const apretar of ['alta', 'media', 'ligera']) bien('comprimir ' + apretar, C5, 'comprimir', { apretar }, (f, e) => {
    pesos[apretar] = statSync(f[0]).size; assert.match(e, /\(-|−\d+ %\)/); assert.equal(palabras(f[0]).length, 5);
    const [, , , w, h, color] = sh('pdfimages', '-list', f[0]).trim().split('\n')[2].trim().split(/\s+/);
    assert.deepEqual([w, color], [{ alta: '2573', media: '1755', ligera: '1170' }[apretar], 'rgb']); assert.ok(Math.abs(w / h - 1.5) < .01);
    // y la foto se ve igual que antes
    const saca = (g, s) => execFileSync('pdftoppm', ['-r', '50', '-f', '2', '-l', '2', '-singlefile', '-png', g, join(M, s)]);
    saca(join(M, C5), 'zz-a'); saca(f[0], 'zz-b');
    const d = parseFloat(spawnSync('compare', ['-metric', 'PSNR', join(M, 'zz-a.png'), join(M, 'zz-b.png'), 'null:'], { encoding: 'utf8' }).stderr);
    assert.ok(d > 28, 'se parece poco: ' + d);
  });
  test('pdf: cada nivel pesa menos', () => assert.ok(pesos.ligera < pesos.media && pesos.media < pesos.alta && pesos.alta < statSync(join(M, C5)).size, JSON.stringify(pesos)));
  test('pdf: comprimir uno sin fotos', async () => { const r = await hacer(D2, 'comprimir'); if (r.f.length) assert.ok(statSync(r.f[0]).size < statSync(join(M, D2)).size); else assert.match(r.estado, /ya va muy apretado/); });
  test('pdf: comprimir dos veces no lo engorda', async () => { const a = await hacer(C5, 'comprimir', { apretar: 'ligera' }); writeFileSync(join(M, 'zz-ya.pdf'), readFileSync(a.f[0])); assert.match((await hacer('zz-ya.pdf', 'comprimir', { apretar: 'alta' })).estado, /ya va muy apretado/); });
  test('pdf: 200 páginas sueltas en un rato razonable', async () => {
    hacerPdf(join(M, 'zz-largo.pdf'), 200, null, 'OTRO', false);
    const t = Date.now(), r = await hacer('zz-largo.pdf', 'paginas', { hojas: '', modo: 'sueltas' });
    assert.match(r.estado, /200 PDF/); assert.ok(Date.now() - t < 15000, `${Date.now() - t} ms`); assert.match(sh('pdftotext', r.f.filter(x => x.endsWith('.pdf'))[122], '-'), /OTRO123/);
  });
  let cerrado;
  bien('poner contraseña', C5, 'cerrar', { clave: 'cañón € 1' }, f => {
    cerrado = 'zz-cerrado.pdf'; writeFileSync(join(M, cerrado), readFileSync(f[0]));
    assert.match(sh('pdfinfo', '-upw', 'cañón € 1', f[0]), /AES-256/); assert.equal(palabras(f[0], '-upw', 'cañón € 1').length, 5);
    assert.notEqual(spawnSync('pdfinfo', [f[0]]).status, 0); assert.deepEqual(dentro(f[0]), []);
  });
  mal('contraseña vacía', C5, 'cerrar', { clave: '  ' }, /Escribe la contraseña/);
  test('pdf: con contraseña no se puede más', async () => {
    assert.match((await hacer(cerrado, 'abrir', { clave: 'otra' })).estado, /Esa no es la contraseña/); assert.match((await hacer(cerrado, 'abrir', { clave: '' })).estado, /Necesita contraseña/);
    assert.match((await hacer([D2, cerrado], 'juntar')).estado, /zz-cerrado\.pdf: tiene contraseña/); assert.match((await hacer(cerrado, 'comprimir')).estado, /Tiene contraseña/);
  });
  test('pdf: quitar contraseña', async () => { const r = await hacer(cerrado, 'abrir', { clave: 'cañón € 1' }); assert.match(r.estado, /^Guardado/, r.estado); assert.equal(palabras(r.f[0]).length, 5); assert.match(sh('pdfinfo', r.f[0]), /Encrypted:\s+no/); });
  mal('quitar la que no hay', D2, 'abrir', { clave: 'x' }, /No tiene contraseña/); mal('uno roto', ['doc.pdf', 'roto.pdf'], 'juntar', {}, /roto\.pdf: no he podido abrirlo/);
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
