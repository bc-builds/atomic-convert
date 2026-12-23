// Abre la app ya instalada (APP) y convierte unas cuantas cosas. Lo lanza GitHub Actions en Windows; en Linux vale con APP=electron ARGUMENTOS=.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { _electron } from 'playwright-core';

const M = mkdtempSync(join(tmpdir(), 'ñu muestras ')), salida = mkdtempSync(join(tmpdir(), 'salida '));
const ff = process.platform === 'win32' ? join(dirname(process.env.APP), 'resources', 'ffmpeg.exe') : 'ffmpeg';
const video = ['-f', 'lavfi', '-i', 'testsrc2=s=320x240:d=2', '-f', 'lavfi', '-i', 'sine=440:d=2'];
execFileSync(ff, ['-v', 'error', ...video, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(M, 'clip año.mp4')]);
execFileSync(ff, ['-v', 'error', ...video.slice(0, 4), '-frames:v', '1', join(M, 'foto.png')]);
writeFileSync(join(M, 'nota.md'), '# Otoño\n\nHola **Núñez**\n\n- uno\n- dos\n');
writeFileSync(join(M, 'tabla.csv'), 'Código;Nombre\n00123;Peña\n');

const app = await _electron.launch({ executablePath: process.env.APP, args: process.env.ARGUMENTOS?.split(' ') ?? [], env: { ...process.env, ATOMIC_CONVERT_CARPETA: salida } });
try {
  const p = await app.firstWindow();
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
} finally { await app.close(); }
