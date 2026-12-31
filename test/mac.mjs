// En un Mac de usar y tirar (GitHub). «instalar DMG»: abre el .dmg y lleva la app a Aplicaciones.
// «actualizar DMG»: con un GitHub de mentira, huella mala, trabajo a medias, .dmg estropeado, al cerrar y con el botón
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as dormir } from 'node:timers/promises';
import { _electron } from 'playwright-core';

const [, , que, dmg] = process.argv, APP = '/Applications/Atomic Convert.app', EXE = APP + '/Contents/MacOS/Atomic Convert', DISCO = '/Volumes/Atomic Convert';
const DATOS = join(homedir(), 'Library/Application Support/Atomic Convert'), LOG = join(DATOS, 'actualizar.log');
const orden = (...a) => execFileSync(a[0], a.slice(1), { encoding: 'utf8' });
const foto = n => { mkdirSync('capturas', { recursive: true }); spawnSync('screencapture', ['-x', `capturas/${n}.png`]); };
const registro = () => existsSync(LOG) ? readFileSync(LOG, 'utf8') : '';
const veces = t => registro().split(t).length - 1;
const nodo = () => existsSync(APP) ? statSync(APP).ino : 0;
const abiertas = () => spawnSync('pgrep', ['-f', `^${EXE}( |$)`], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).length;
const salir = () => orden('osascript', '-e', 'tell application "Atomic Convert" to quit');
/** Mira algo dentro de la app abierta como la abres tú: Playwright la lanza de otra forma y macOS no le pasa los archivos */
async function dentro(codigo) {
  const p = (await fetch('http://127.0.0.1:9333/json').then(r => r.json()).catch(() => [])).find(x => x.type === 'page');
  if (!p) return;
  const ws = new WebSocket(p.webSocketDebuggerUrl);
  await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = mal; });
  const r = await new Promise(ok => { ws.onmessage = m => ok(JSON.parse(m.data)); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: codigo } })); });
  ws.close();
  return r.result?.result?.value;
}
async function esperar(texto, segundos, mirar) {
  for (const fin = Date.now() + segundos * 1000; Date.now() < fin; await dormir(500)) if (await mirar()) return console.log('bien:', texto);
  foto('fallo');
  throw Error('No ha pasado: ' + texto);
}

async function instalar() {
  orden('open', dmg);
  await esperar('se abre el .dmg', 60, () => existsSync(DISCO + '/Atomic Convert.app'));
  await dormir(6000);
  foto('1-dmg');
  assert.deepEqual(readdirSync(DISCO).filter(x => !x.startsWith('.')).sort(), ['Aplicaciones', 'Atomic Convert.app']);
  orden('ditto', DISCO + '/Atomic Convert.app', APP);
  orden('hdiutil', 'detach', DISCO, '-force');
  orden('codesign', '--verify', '--deep', '--strict', APP);
  // aquí no hay un macOS 12, pero sí se puede mirar qué pide cada pieza
  const pide = [orden('defaults', 'read', APP + '/Contents/Info', 'LSMinimumSystemVersion').trim(), ...[EXE, APP + '/Contents/Resources/ffmpeg', APP + '/Contents/Frameworks/Electron Framework.framework/Electron Framework']
    .map(f => /(?:minos|version) (\d+[.\d]*)/.exec(orden('vtool', '-show-build', f))[1])];
  console.log('bien: pide macOS', pide.join(', '));
  assert.ok(pide.every(v => parseInt(v) <= 12), 'no vale para macOS 12');
  const M = mkdtempSync(join(tmpdir(), 'abrir ')), titulos = () => dentro("[...document.querySelectorAll('.ficha h2')].map(x => x.textContent).join()");
  for (const n of ['año.png', 'otra.png']) orden(APP + '/Contents/Resources/ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x240', '-frames:v', '1', join(M, n));
  orden('open', APP, '--args', '--remote-debugging-port=9333');
  await esperar('se abre', 60, () => abiertas() === 1 && veces('--- Abierta la') === 1 && dentro('document.title'));
  await dormir(4000);
  foto('2-ventana');
  orden('open', '-a', APP, join(M, 'año.png'));
  await esperar('«Abrir con», con la app abierta', 20, async () => (await titulos())?.includes('año.png'));
  foto('3-abrir-con');
  assert.equal(abiertas(), 1);
  salir();
  await esperar('se cierra con Salir', 20, () => !abiertas());
  orden('open', '-a', APP, join(M, 'otra.png'), '--args', '--remote-debugging-port=9333');
  await esperar('«Abrir con», con la app cerrada', 60, async () => (await titulos())?.includes('otra.png'));
  salir();
  await esperar('se cierra', 20, () => !abiertas());
}

async function actualizar() {
  const web = mkdtempSync(join(tmpdir(), 'web ')), chip = process.arch === 'arm64' ? 'Apple-Silicon' : 'Intel';
  let release;
  const servidor = createServer((pet, res) => {
    if (pet.url.startsWith('/releases/')) return res.end(JSON.stringify(release));
    createReadStream(join(web, decodeURIComponent(pet.url))).on('error', () => res.writeHead(404).end()).pipe(res);
  }).listen(0, '127.0.0.1');
  await new Promise(r => servidor.once('listening', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const publicar = (version, f, huella) => {
    copyFileSync(f, join(web, version));
    huella ??= createHash('sha256').update(readFileSync(f)).digest('hex');
    release = { tag_name: 'v' + version, body: 'Texto\n\n<!--novedades [{"n":99,"pc":["Prueba"]}]-->\n', assets: ['Intel', 'Apple-Silicon'].map(c =>
      ({ name: `Atomic-Convert-${version}-${c}.dmg`, digest: 'sha256:' + (c === chip ? huella : '00'), browser_download_url: c === chip ? `${base}/${version}` : base + '/nada' })) };
  };
  orden('launchctl', 'setenv', 'ATOMIC_CONVERT_VERSIONES', base);
  process.env.ATOMIC_CONVERT_VERSIONES = base;
  process.env.APP = EXE;
  // abre la app, espera a que el registro diga algo nuevo y la cierra
  const usar = async texto => {
    const antes = veces(texto);
    orden('open', APP);
    await esperar(`dice «${texto}»`, 90, () => veces(texto) > antes);
    await dormir(2000);
    salir();
    await esperar('se cierra', 20, () => !abiertas());
  };
  const mia = nodo();

  console.log('--- huella que no coincide');
  publicar('9.0.1', dmg, '0'.repeat(64));
  await usar('no coincide con el publicado');
  await dormir(4000);
  assert.ok(nodo() === mia && !veces('Instalando la') && !existsSync(join(DATOS, 'nueva.dmg')));

  console.log('--- cerrar con una conversión a medias');
  publicar('9.0.2', dmg);
  await new Promise((ok, mal) => spawn(process.execPath, ['test/a-medias.mjs'], { stdio: 'inherit' }).on('close', c => c ? mal(Error('a-medias.mjs')) : ok()));
  await dormir(4000);
  assert.ok(nodo() === mia && veces('No instalo la 9.0.2: había una conversión a medias') === 1);

  console.log('--- un .dmg con la app estropeada');
  const mala = mkdtempSync(join(tmpdir(), 'mala ')), malo = join(web, 'malo.dmg');
  orden('ditto', APP, mala + '/Atomic Convert.app');
  appendFileSync(mala + '/Atomic Convert.app/Contents/Resources/instalar.sh', '\n# tocado');
  orden('hdiutil', 'create', '-quiet', '-volname', 'Atomic Convert', '-srcfolder', mala, malo);
  publicar('9.0.3', malo);
  await usar('La 9.0.3 está bajada y comprobada');
  await dormir(15000);
  assert.ok(nodo() === mia && veces('Instalando la 9.0.3') === 1 && !veces('Instalada\n'));
  console.log('bien: se queda la de antes');

  console.log('--- actualización normal, al cerrar');
  publicar('9.0.4', dmg);
  await usar('La 9.0.4 está bajada y comprobada');
  await esperar('cambia la app', 90, () => nodo() && nodo() !== mia && veces('Instalada\n') === 1);
  await dormir(4000);
  assert.equal(abiertas(), 0, 'se ha vuelto a abrir');
  orden('codesign', '--verify', '--deep', '--strict', APP);

  console.log('--- con el botón');
  publicar('9.0.5', dmg);
  const otra = nodo(), app = await _electron.launch({ executablePath: EXE }), p = await app.firstWindow();
  await p.waitForSelector('#novedad:not([hidden])', { timeout: 90000 });
  assert.equal(await p.innerText('#novedad p'), 'Hay versión nueva: 9.0.5. Se instala sola al cerrar');
  assert.deepEqual(await p.locator('#novedad li').allTextContents(), ['Prueba']);
  const cerrada = new Promise(r => app.on('close', r));
  await p.click('#novedad button');
  await cerrada;
  await esperar('cambia la app', 90, () => nodo() && nodo() !== otra && veces('Instalada\n') === 2);
  await esperar('y se vuelve a abrir', 60, () => abiertas() === 1);
  await dormir(3000);
  foto('4-actualizada');
  salir();
  await esperar('se cierra', 20, () => !abiertas());
  assert.deepEqual(readdirSync('/Applications').filter(x => x.startsWith('.atomic')), []);
  servidor.close();
  orden('launchctl', 'unsetenv', 'ATOMIC_CONVERT_VERSIONES');
}

try { await { instalar, actualizar }[que](); console.log('TODO BIEN'); } catch (e) { foto('fallo'); console.error(e); process.exitCode = 1; } finally {
  console.log('--- actualizar.log\n' + registro().slice(-5000));
}
process.exit();
