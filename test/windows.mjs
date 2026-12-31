// Abre la app ya instalada (APP) y convierte unas cuantas cosas. Lo lanza GitHub Actions en Windows y en Mac; en Linux vale con APP=electron ARGUMENTOS=.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';
import { _electron } from 'playwright-core';

const M = mkdtempSync(join(tmpdir(), 'ñu muestras ')), salida = mkdtempSync(join(tmpdir(), 'salida ')), datos = mkdtempSync(join(tmpdir(), 'datos '));
const ff = { win32: join(dirname(process.env.APP), 'resources', 'ffmpeg.exe'), darwin: join(dirname(process.env.APP), '../Resources/ffmpeg') }[process.platform] ?? 'ffmpeg';
const video = ['-f', 'lavfi', '-i', 'testsrc2=s=320x240:d=2', '-f', 'lavfi', '-i', 'sine=440:d=2'];
execFileSync(ff, ['-v', 'error', ...video, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(M, 'clip año.mp4')]);
execFileSync(ff, ['-v', 'error', ...video.slice(0, 4), '-frames:v', '1', join(M, 'foto.png')]);
writeFileSync(join(M, 'nota.md'), '# Otoño\n\nHola **Núñez**\n\n- uno\n- dos\n');
writeFileSync(join(M, 'raro.xyz'), 'x');
writeFileSync(join(M, 'tabla.csv'), 'Código;Nombre\n00123;Peña\n');

// las opciones de cada gráfica existen en este ffmpeg: aquí no se pueden usar, pero sí comprobar
const g = await build({ entryPoints: [join(import.meta.dirname, '../ui/motores/grafica.ts')], bundle: true, format: 'esm', write: false });
const { GRAFICAS } = await import('data:text/javascript;base64,' + Buffer.from(g.outputFiles[0].contents).toString('base64'));
if (process.platform === 'win32') for (const [codec, { calidad, caudal }] of Object.entries(GRAFICAS)) {
  const ayuda = execFileSync(ff, ['-hide_banner', '-h', 'encoder=' + codec], { encoding: 'utf8' });
  for (const [k, v] of [...calidad, caudal].flatMap(l => l.flatMap((x, i) => i % 2 ? [] : [[x, l[i + 1]]]))) if (!['-b:v', '-global_quality'].includes(k)) {
    const desde = ayuda.search(new RegExp(`^  ${k} `, 'm')), trozo = ayuda.slice(desde).split(/\n  -/)[0];
    assert.ok(desde >= 0, `${codec} no tiene ${k}`);
    if (isNaN(v)) assert.match(trozo, new RegExp(`^     ${v} `, 'm'), `${codec} ${k} ${v}`);
  }
  console.log(codec, 'entiende las opciones');
}

const app = await _electron.launch({ executablePath: process.env.APP, args: process.env.ARGUMENTOS?.split(' ') ?? [], env: { ...process.env, ATOMIC_CONVERT_CARPETA: salida, ATOMIC_CONVERT_DATOS: datos } });
try {
  const p = await app.firstWindow();
  console.log('Gráfica:', await p.evaluate(() => window.ordenador.grafica()) || 'ninguna');
  p.on('console', m => { if (m.type() === 'error') console.log('consola:', m.text().slice(0, 300)); });
  await p.waitForSelector('#carpeta:not([hidden])');
  assert.equal(await p.title(), 'Atomic Convert');
  const inicio = { webp: 'RIFF', jpg: '\xff\xd8', avif: '\0\0\0', pdf: '%PDF', docx: 'PK', xlsx: 'PK', mp3: 'ID3', gif: 'GIF8', webm: '\x1a\x45', mkv: '\x1a\x45', epub: 'PK' };
  for (const [n, ...aes] of [['foto.png', 'webp', 'jpg', 'avif', 'pdf'], ['clip año.mp4', 'mp3', 'gif', 'webm', 'mkv'], ['nota.md', 'pdf', 'docx', 'epub'], ['tabla.csv', 'xlsx', 'pdf'], ]) for (const a of aes) {
    await p.setInputFiles('#archivos', join(M, n));
    await p.waitForSelector('.ficha .lleno', { timeout: 15000 }).catch(async e => { console.log('aviso:', await p.locator('#aviso').textContent()); throw e; });
    const antes = await p.locator('.casilla').count();
    await p.evaluate(x => { const i = document.querySelector(`.ficha input[value="${x}"]`); i.click(); i.form.querySelector('.lleno').click(); }, a);
    const c = p.locator('.casilla').nth(antes);
    await c.getByText('Quitar', { exact: true }).waitFor({ timeout: 90000 });
    const estado = (await c.locator('.estado').textContent()).trim();
    console.log(`${n} → ${a}: ${estado}`);
    assert.match(estado, /^Guardado/);
    const f = readFileSync(join(salida, n.replace(/\.\w+$/, '.' + a)));
    assert.ok(f.length > 200 && f.toString('latin1').startsWith(inicio[a]), `${a} no es lo que dice ser`);
  }

  // que no pase de 0,05 MB, y sin cambiar de formato
  await p.setInputFiles('#archivos', join(M, 'clip año.mp4'));
  await p.waitForSelector('.ficha input[value=mp4]', { state: 'attached', timeout: 15000 });
  await p.evaluate(() => { const i = document.querySelector('.ficha input[value=mp4]'); i.click(); i.form.tope.value = '0,05'; i.form.querySelector('.lleno').click(); });
  await p.locator('.casilla').last().getByText('Quitar', { exact: true }).waitFor({ timeout: 90000 });
  const chico = readFileSync(join(salida, 'clip año.mp4'));
  console.log('clip año.mp4 en 0,05 MB:', chico.length);
  assert.ok(chico.length > 25000 && chico.length <= 50000);

  // archivos que llegan de fuera con la app abierta
  const llegan = async (n, titulo) => { await p.locator('.ficha h2', { hasText: titulo }).waitFor({ timeout: 30000 }); console.log(`${n}: ${titulo}`); await p.locator('.ficha .quitar').click(); };
  for (const n of ['foto.png', 'otra.png']) writeFileSync(join(M, n), readFileSync(join(M, 'foto.png')));
  for (const n of ['foto.png', 'otra.png']) execFileSync(process.env.APP, [...process.env.ARGUMENTOS?.split(' ') ?? [], join(M, n)], { timeout: 20000, env: { ...process.env, ATOMIC_CONVERT_DATOS: datos } });
  await p.waitForTimeout(500);
  await llegan('Abierta dos veces más', '2 imágenes');
  if (process.platform === 'win32') {   // el clic derecho de verdad, por el Explorador
    execFileSync('pwsh', ['-NoProfile', '-File', join(import.meta.dirname, 'clic-derecho.ps1'), M], { stdio: 'inherit', timeout: 60000, env: { ...process.env, ATOMIC_CONVERT_DATOS: datos } });
    await llegan('Clic derecho', '2 imágenes');
  }
  assert.ok(!await p.isVisible('#nuevo'));   // recién instalada: nada que contar
  await p.evaluate(() => localStorage.clear());   // como quien viene de una versión sin novedades
} finally { await app.close(); }
writeFileSync(join(datos, 'actualizar.log'), '');

// y con la app cerrada
const otra = await _electron.launch({ executablePath: process.env.APP, args: [...process.env.ARGUMENTOS?.split(' ') ?? [], join(M, 'clip año.mp4')], env: { ...process.env, ATOMIC_CONVERT_CARPETA: salida, ATOMIC_CONVERT_DATOS: datos, ATOMIC_CONVERT_GRAFICA: 'h264_nvenc' } });
try {
  const p = await otra.firstWindow();
  await p.locator('.ficha h2', { hasText: 'clip año.mp4' }).waitFor({ timeout: 30000 });
  console.log('Abierta con un archivo: bien');
  const pc = JSON.parse(readFileSync(join(import.meta.dirname, '../ui/novedades.json'), 'utf8')).slice(0, 3).flatMap(x => x.pc ?? []);
  assert.deepEqual(await p.locator('#nuevo li').allTextContents(), pc);
  if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, 'pc-novedades.png') });
  // la gráfica que no hay: tiene que acabarlo el procesador, también con tamaño máximo
  for (const [a, q] of [['mkv', 'media'], ['mp4', 'tope']]) {
    if (a === 'mp4') await p.setInputFiles('#archivos', join(M, 'clip año.mp4'));
    await p.waitForSelector('.ficha input[value=mp4]', { state: 'attached' });
    await p.evaluate(([a, q]) => { const f = document.querySelector('.ficha form'); f.querySelector(`input[value=${a}]`).click(); f.querySelector(`input[value=${q}]`).click(); f.tope.value = '0,05'; if (!f.grafica.checked) f.grafica.click(); }, [a, q]);
    assert.match(await p.locator('.rapida').innerText(), /NVIDIA/);
    if (process.env.FOTOS) await p.screenshot({ path: join(process.env.FOTOS, 'pc-grafica.png'), fullPage: true });
    await p.locator('.ficha .lleno').evaluate(b => b.click());
    const c = p.locator('.casilla').last();
    await c.getByText('Quitar', { exact: true }).waitFor({ timeout: 90000 });
    const estado = (await c.locator('.estado').textContent()).trim();
    console.log(`Sin gráfica, a ${a}: ${estado}`);
    assert.match(estado, /^Guardado.*con el procesador: la gráfica no ha podido$/);
  }
  await p.click('#nuevo button');
  await p.reload();
  await p.waitForSelector('#carpeta:not([hidden])');
  await p.waitForTimeout(500);
  assert.ok(!await p.isVisible('#nuevo'));
  console.log('Novedades: una vez');
} finally { await otra.close(); }
