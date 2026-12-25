import 'core-js/actual';   // los WebView de Android sin actualizar no traen lo más nuevo de JavaScript
import lista from './novedades.json';
import { admitidos, conCalidad, extension, EXTENSIONES, familia, MISMO, NOMBRES, recortable, salidas, salidasComunes, sinExtension, SOLO_OFICINA, type Calidad, type Familia, type Medida } from './formatos';
import { convertir, juntar, seguirPdf } from './motores';
import { GRAFICAS, SALE } from './motores/grafica';
import { pararObrero, type Trabajo as Encargo } from './motores/comun';
import { Ritmo } from './ritmo';
import { ORDENES, SeguirPdf, type Orden } from './seguir-pdf';
import { Recortar, type Corte } from './recortar';
import { puente, type Avance, type Entrada, type Nueva, type Salida } from './puente';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let oficina = false, grafica = '';

const peso = (b: number) => b >= 1e9 ? `${(b / 1e9).toFixed(1).replace('.', ',')} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`;
function crear<K extends keyof HTMLElementTagNameMap>(que: K, clase = '', texto = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(que);
  if (clase) e.className = clase;
  if (texto) e.textContent = texto;
  return e;
}
const boton = (texto: string, alPulsar: () => void) => { const b = crear('button', 'accion', texto); b.type = 'button'; b.onclick = alPulsar; return b; };
function avisar(...textos: string[]) {
  $('aviso').replaceChildren(...textos.map(t => { const p = crear('p'); p.append(crear('span', '', t)); return p; }));
  $('aviso').hidden = !textos.length;
}

// ---- lo que sueltas se junta por tipo, y cada tipo elige su formato ----
type Novedades = { n: number; pc?: string[]; movil?: string[] }[];
const NOVEDADES: Novedades = lista;
interface Suelto { ent: Entrada; de: string }
const tandas = new Map<Familia, { sueltos: Suelto[]; e: HTMLElement; recorte?: Recortar | null }>();
const VISIBLES = ['png', 'jpg', 'webp', 'avif', 'gif', 'bmp', 'svg', 'ico'];
const MIME: Record<string, string> = { jpg: 'image/jpeg', svg: 'image/svg+xml', ico: 'image/x-icon' };

async function ponerFoto(img: HTMLImageElement, ent: Entrada, ext: string): Promise<boolean> {
  if (!VISIBLES.includes(ext) || ent.bytes > 40e6) return false;
  const url = URL.createObjectURL(new Blob([await puente.leer(ent.id) as BlobPart], { type: MIME[ext] ?? 'image/' + ext }));
  img.src = url;
  try { await img.decode(); return true; } catch { img.removeAttribute('src'); return false; } finally { URL.revokeObjectURL(url); }
}

function recibir(entradas: Entrada[]) {
  const quejas: string[] = [], tocadas = new Set<Familia>();
  for (const ent of entradas) {
    const de = extension(ent.nombre), f = familia(de);
    if (!f) { quejas.push(de ? `${ent.nombre}: no sé convertir .${de}` : `${ent.nombre}: no sé qué tipo de archivo es`); continue; }
    if (!salidas(de, oficina).length) {
      quejas.push(SOLO_OFICINA.includes(de) ? `${ent.nombre}: ${puente.movil ? 'este formato solo va en el ordenador' : 'para este formato instala LibreOffice (es gratis) y vuelve a abrir la app'}` : `${ent.nombre}: no hay a qué convertirlo`);
      continue;
    }
    if (!tandas.has(f)) tandas.set(f, { sueltos: [], e: crear('article', 'ficha sinfoto') });
    tandas.get(f)!.sueltos.push({ ent, de });
    tocadas.add(f);
  }
  avisar(...quejas.slice(0, 5), ...(quejas.length > 5 ? [`Y ${quejas.length - 5} más`] : []));
  for (const f of tocadas) pintarFicha(f);
  if (tocadas.size) tandas.get([...tocadas][0])!.e.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

const opcion = (nombre: string, valor: string, texto: string, puesta: boolean) => {
  const l = crear('label'), r = crear('input');
  Object.assign(r, { type: 'radio', name: nombre, value: valor });
  r.defaultChecked = puesta;
  l.append(r, crear('span', '', texto));
  return l;
};
function grupo(titulo: string, opciones: HTMLElement[]) {
  const f = crear('fieldset'), o = crear('div', 'opciones');
  o.append(...opciones);
  f.append(crear('legend', '', titulo), o);
  return f;
}

function pintarFicha(f: Familia) {
  const { sueltos, e } = tandas.get(f)!, exts = sueltos.map(s => s.de), grupos = salidasComunes(exts, oficina), form = crear('form');
  const recorte = recortable(f) && sueltos.length === 1 ? new Recortar(sueltos[0].ent, f === 'video', boton, () => cambia()) : null;
  tandas.get(f)!.recorte?.soltar();
  tandas.get(f)!.recorte = recorte;
  const nombre = sueltos.length === 1 ? sueltos[0].ent.nombre : `${sueltos.length} ${NOMBRES[f][1]}`;
  const anterior = new FormData(e.querySelector('form') ?? undefined);
  const primero = (g => g.includes(anterior.get('a') as string) ? anterior.get('a') as string : g[0])(grupos.flatMap(g => g.formatos));
  form.append(crear('h2', '', nombre), crear('p', 'datos', [...new Set(exts)].map(x => (sueltos.length > 1 ? exts.filter(y => y === x).length + ' ' : '') + x.toUpperCase()).join(', ') + ' / ' + peso(sueltos.reduce((t, s) => t + s.ent.bytes, 0))));
  const enPdf = grupos.some(g => g.formatos.includes('pdf:comprimir')) ? new SeguirPdf(sueltos, anterior, grupo, opcion, boton) : null;
  for (const g of grupos) form.append(grupo(g.titulo, g.formatos.map(x => opcion('a', x, x.startsWith('pdf:') ? ORDENES[x.slice(4)][0] : x.toUpperCase() + (g.titulo !== MISMO ? '' : f === 'imagen' ? (conCalidad(x, f) ? ' más ligero o pequeño' : ' más pequeño') : !recorte ? ' más ligero' : conCalidad(x, f) ? ' más ligero o recortado' : ' recortado'), x === primero))));
  const calidad = grupo('Calidad', [['alta', 'Alta'], ['media', 'Media'], ['ligera', 'Que pese poco'], ['tope', 'Tamaño máximo']].map(([v, t]) => opcion('calidad', v, t, v === (anterior.get('calidad') ?? 'alta'))));
  const PESOS = f === 'imagen' ? ['0,5', '1', '2', '5'] : f === 'audio' ? ['5', '10', '25'] : ['10', '25', '50', '100'];
  const mb = crear('input'), campo = crear('label', 'mb'), tope = grupo('Que no pase de', [campo, ...PESOS.map(x => boton(x + ' MB', () => { mb.value = x; }))]);
  Object.assign(mb, { name: 'tope', inputMode: 'decimal', autocomplete: 'off', required: true, pattern: '\\s*\\d+([.,]\\d+)?\\s*', title: 'Un número, como 10 o 2,5', value: anterior.get('tope') ?? PESOS[f === 'imagen' ? 1 : 0] });
  campo.append(mb, 'MB');
  // el tamaño de las fotos
  const MEDIDAS = { ancho: ['Píxeles de ancho', 'px', ['640', '1080', '1920', '3840']], largo: ['Píxeles del lado largo', 'px', ['640', '1080', '1920', '3840']], pct: ['A qué tanto por ciento', '%', ['25', '50', '75']] } as const;
  const medir = grupo('Tamaño', [['', 'Igual'], ['ancho', 'Ancho'], ['largo', 'Lado largo'], ['pct', 'Porcentaje']].map(([v, t]) => opcion('medir', v, t, v === (anterior.get('medir') ?? ''))));
  const cuanto = crear('input'), unidad = crear('i'), caja = crear('label', 'mb'), medidas = grupo('', [caja]);
  Object.assign(cuanto, { name: 'cuanto', inputMode: 'numeric', autocomplete: 'off', required: true, pattern: '\\s*\\d{1,5}\\s*', title: 'Un número sin decimales, como 1920', value: anterior.get('cuanto') ?? '' });
  caja.append(cuanto, unidad);
  let puesta = String(anterior.get('medir') ?? '');
  const pintarMedidas = (que: Medida['que']) => {
    const [titulo, u, valores] = MEDIDAS[que];
    if ((MEDIDAS[puesta as Medida['que']]?.[1] ?? '') !== u) cuanto.value = u === '%' ? '50' : '1920';
    puesta = que;
    medidas.querySelector('legend')!.textContent = titulo;
    unidad.textContent = u;
    caja.parentElement!.replaceChildren(caja, ...valores.map(x => boton(u === '%' ? x + ' %' : x, () => { cuanto.value = x; })));
  };
  const uno = crear('label', 'marca'), marca = crear('input');
  Object.assign(marca, { type: 'checkbox', name: 'juntar' });
  marca.defaultChecked = true;
  uno.append(marca, crear('span', '', 'Todas en un solo PDF'));
  const rapida = crear('label', 'marca rapida'), conGrafica = crear('input');
  Object.assign(conGrafica, { type: 'checkbox', name: 'grafica' });
  conGrafica.checked = localStorage.grafica === 'si';
  conGrafica.onchange = () => { localStorage.grafica = conGrafica.checked ? 'si' : 'no'; };
  rapida.append(conGrafica, crear('span'));
  const dale = crear('button', 'lleno');
  /** Con el mismo formato solo hay algo que hacer si se recorta o se pone un tope */
  const elegido = () => {
    const d = new FormData(form), [a, hacer = ''] = String(d.get('a')).split(':'), mismo = exts.every(x => x === a), corte = recorte?.corte ?? null;
    const que = f === 'imagen' && (a === 'pdf' || familia(a) === 'imagen') ? String(d.get('medir') ?? '') as Medida['que'] | '' : '', medida: Medida | null = que ? { que, n: parseInt(cuanto.value) || 0 } : null;
    return { d, a, hacer, mismo, corte, medida, limitar: conCalidad(a, f) && ((mismo && !corte && !medida) || d.get('calidad') === 'tope') };
  };
  const cambia = () => {
    const { a, hacer, mismo, corte, medida, limitar } = elegido();
    enPdf?.mostrar(hacer);
    medir.hidden = !(f === 'imagen' && (a === 'pdf' || familia(a) === 'imagen'));
    medidas.hidden = medidas.disabled = !medida;
    if (medida && (medida.que !== puesta || !unidad.textContent)) pintarMedidas(medida.que);
    recorte?.titulo();
    const quedan = limitar || corte || medida ? sueltos.length : sueltos.filter(s => s.de !== a).length;
    calidad.hidden = (mismo && !corte && !medida) || !conCalidad(a, f);
    tope.hidden = tope.disabled = !limitar;
    uno.hidden = !(a === 'pdf' && f === 'imagen' && sueltos.length > 1);
    rapida.hidden = !(grafica && f === 'video' && SALE.includes(a));
    if (grafica) rapida.lastElementChild!.textContent = `Usar la gráfica ${GRAFICAS[grafica].marca}: más rápido, algo menos de detalle`;
    dale.textContent = hacer ? `${ORDENES[hacer][1]} →` : mismo ? `${f === 'imagen' && (medida || !limitar) ? 'Encoger' : corte || !limitar ? 'Recortar' : 'Aligerar'} ${quedan > 1 ? quedan + ' ' : ''}${a.toUpperCase()} →` : `Convertir ${quedan > 1 && uno.hidden ? quedan + ' ' : ''}a ${a.toUpperCase()} →`;
  };
  form.append(...(recorte ? [recorte.e] : []), ...(enPdf ? [enPdf.e] : []), medir, medidas, calidad, tope, uno, rapida, dale);
  form.onchange = cambia;
  form.onsubmit = ev => {
    ev.preventDefault();
    const { d, a, hacer, mismo, corte, medida, limitar } = elegido(), q = d.get('calidad') === 'tope' ? 'alta' : String(d.get('calidad')) as Calidad;
    const max = Math.floor(parseFloat(String(d.get('tope') ?? 0).replace(',', '.')) * 1e6);
    if (enPdf && hacer) {
      const orden = enPdf.orden(hacer);
      if (typeof orden === 'string') return avisar(orden);
      quitar();
      avisar();
      for (const van of hacer === 'juntar' ? [sueltos] : sueltos.map(s => [s])) encolar(van, 'pdf', 'alta', 0, '', null, null, hacer === 'juntar', orden);
      $('trabajos').lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (typeof corte === 'string') return avisar(corte);
    if (medida && (medida.n < 1 || (medida.que === 'pct' && medida.n > 99))) return avisar(medida.que === 'pct' ? 'Pon un porcentaje entre 1 y 99' : 'Pon al menos 1 píxel');
    if (mismo && !corte && !medida && !limitar) return avisar(f === 'imagen' ? 'Elige en «Tamaño» cuánto la quieres encoger' : 'Abre «Recortar» y pon desde dónde o hasta dónde');
    if (!tope.hidden && max < 1000) return avisar('Eso es demasiado poco: pon al menos 0,001 MB');
    const van = sueltos.filter(s => s.de !== a || corte || medida || (max && s.ent.bytes > max));
    quitar();
    const ya = sueltos.length - van.length;
    avisar(...(ya ? [max ? `${ya > 1 ? `${ya} ya pesan` : sueltos.length > 1 ? 'Uno ya pesa' : 'Ya pesa'} menos de ${String(d.get('tope')).trim()} MB, así que no hace falta tocar nada`
      : `${ya} ya ${ya > 1 ? 'eran' : 'era'} ${a.toUpperCase()}, así que no hace falta tocar nada`] : []));
    if (!uno.hidden && d.get('juntar')) encolar(van, a, q, 0, '', null, medida, true); else for (const s of van) encolar([s], a, q, max, !rapida.hidden && conGrafica.checked ? grafica : '', corte, medida, false);
    $('trabajos').lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  const quitar = () => { recorte?.soltar(); e.remove(); tandas.delete(f); };
  const fuera = boton('Quitar', quitar);
  fuera.classList.add('quitar');
  const trama = crear('div', 'trama'), img = crear('img');
  img.alt = '';
  trama.append(img);
  trama.hidden = true;
  e.classList.add('sinfoto');
  e.replaceChildren(trama, form, fuera);
  if (!e.isConnected) $('fichas').append(e);
  cambia();
  if (f === 'imagen') void ponerFoto(img, sueltos[0].ent, sueltos[0].de).then(ok => { trama.hidden = !ok; e.classList.toggle('sinfoto', !ok); }, () => {});
}

// ---- cola: de una en una, que cada conversión ya usa todo el aparato ----
type Estado = 'cola' | 'marcha' | 'listo' | 'error' | 'cancelado';
interface Trabajo { sueltos: Suelto[]; a: string; calidad: Calidad; tope: number; grafica: string; corte: Corte | null; medida: Medida | null; orden: Orden | null; juntas: boolean; estado: Estado; pct: number | null; salidas: Salida[]; error: string; ritmo: Ritmo; e: HTMLElement }
const cola: Trabajo[] = [];
let enMarcha: Trabajo | null = null;
let tanda: Trabajo[] = [];   // lo que cuenta para la barra de tareas: desde que empieza hasta que no queda nada

function encolar(sueltos: Suelto[], a: string, calidad: Calidad, tope: number, grafica: string, corte: Corte | null, medida: Medida | null, juntas: boolean, orden: Orden | null = null) {
  const e = crear('article', 'casilla');
  e.innerHTML = `<div class="trama" hidden><img alt=""></div><h3><span class="banda"></span></h3><p class="pct" hidden></p>
    <p class="estado" role="status"><span class="banda"></span><span class="banda resta" aria-live="off"></span></p><div class="grupo"></div><i class="linea" style="width:0"></i>`;
  const t: Trabajo = { sueltos, a, calidad, tope, grafica, corte, medida, orden, juntas, estado: 'cola', pct: null, salidas: [], error: '', ritmo: new Ritmo(), e };
  e.querySelector('h3 span')!.textContent = juntas ? `${sueltos.length} ${orden ? 'PDF en uno' : 'imágenes en un PDF'}` : sueltos[0].ent.nombre;
  $('trabajos').append(e);
  cola.push(t);
  tanda.push(t);
  pintar(t);
  void seguir();
}
async function seguir() {
  if (enMarcha) return;
  puente.trabajando?.(cola.length);
  const t = enMarcha = cola.shift() ?? null;
  if (!t) return barra();
  t.estado = 'marcha';
  t.pct = null;
  t.ritmo = new Ritmo();
  pintar(t);
  try {
    const ts: Encargo[] = t.sueltos.map(s => ({ ent: s.ent, de: s.de, a: t.a, calidad: t.calidad, tope: t.tope, grafica: t.grafica, corte: t.corte, medida: t.medida, orden: t.orden, oficina, avance: p => { if (enMarcha === t) { t.pct = p; avance(t); } } }));
    const r = t.orden ? await seguirPdf(ts) : t.juntas ? await juntar(ts, sinExtension(ts[0].ent.nombre)) : await convertir(ts[0]);
    if (enMarcha !== t) return;   // cancelado mientras tanto
    t.salidas = r;
    t.estado = 'listo';
  } catch (e) {
    if (enMarcha !== t) return;
    console.error(e);
    t.error = (e as Error).message || 'Algo ha fallado.';
    t.estado = 'error';
  }
  pintar(t);
  enMarcha = null;
  void seguir();
}
function cancelar(t: Trabajo) {
  t.estado = 'cancelado';
  const i = cola.indexOf(t);
  if (i >= 0) cola.splice(i, 1);
  pintar(t);
  if (enMarcha !== t) return;
  enMarcha = null;
  puente.cancelar();
  pararObrero();
  void seguir();
}

function avance(t: Trabajo) {
  const p = t.estado === 'marcha' ? t.pct : null, e = t.e.querySelector<HTMLElement>('.pct')!;
  e.hidden = p === null;
  e.textContent = p === null ? '' : Math.floor(p) + '%';
  t.e.querySelector<HTMLElement>('.linea')!.style.width = (p ?? 0) + '%';
  if (p !== null) t.ritmo.apuntar(p);
  const resta = p === null ? '' : t.ritmo.queda(), r = t.e.querySelector('.resta')!;
  if (r.textContent !== resta) r.textContent = resta;
  barra();
}
/** El progreso de todo lo que hay, cada archivo según lo que pesa, en el icono de la barra de tareas */
function barra() {
  if (!enMarcha && !cola.length) { tanda = []; return puente.progreso?.(null); }
  const van = tanda.filter(t => t.estado !== 'cancelado'), pesa = (t: Trabajo) => t.sueltos.reduce((s, x) => s + x.ent.bytes, 1);
  const hecho = van.reduce((s, t) => s + pesa(t) * (t.estado === 'marcha' ? (t.pct ?? 0) / 100 : t.estado === 'cola' ? 0 : 1), 0);
  puente.progreso?.(hecho / van.reduce((s, t) => s + pesa(t), 0));
}
let player = false;
function pintar(t: Trabajo) {
  avance(t);
  const A = t.a.toUpperCase(), antes = t.sueltos.reduce((s, x) => s + x.ent.bytes, 0), ahora = t.salidas.reduce((s, x) => s + x.bytes, 0), dif = Math.round((ahora / antes - 1) * 100);
  const compara = (t.orden?.que === 'comprimir' || ['imagen', 'video', 'audio'].includes(familia(t.sueltos[0].de)!)) && antes && dif ? ` (${dif > 0 ? '+' : '−'}${Math.abs(dif)} %)` : '';
  t.e.querySelector('.estado span')!.textContent = { cola: t.orden ? 'En cola' : `En cola / a ${A}`, marcha: t.orden ? 'Trabajando en el PDF…' : `Convirtiendo a ${A}…`, cancelado: 'Cancelado', error: t.error,
    listo: `Guardado / ${t.salidas.length > 1 ? t.salidas.length + ' ' : ''}${A} / ${peso(ahora)}${compara}${t.salidas[0]?.con ? ` / ${t.salidas[0].con}` : ''}` }[t.estado];
  const g = t.e.querySelector('.grupo')!, quitar = boton('Quitar', () => t.e.remove());
  quitar.title = 'Lo quita de aquí, pero el archivo se queda';
  const fallar = (p: Promise<void>) => p.catch(e => avisar(e.message));
  if (t.estado === 'cola' || t.estado === 'marcha') g.replaceChildren(boton('Cancelar', () => cancelar(t)));
  else if (t.estado === 'listo') {
    g.replaceChildren(boton('Ver ▶', () => void fallar(puente.abrir(t.salidas[0].id))),
      ...(player && t.salidas.length === 1 && ['video', 'audio'].includes(familia(t.a)!) ? [boton(familia(t.a) === 'audio' ? 'Oír en Player' : 'Ver en Player', () => void fallar(puente.enPlayer(t.salidas[0].id)))] : []),
      ...(puente.compartir ? [boton('Compartir', () => puente.compartir!(t.salidas.map(s => s.id)))] : []),
      boton('Carpeta', () => void fallar(puente.ensenar(t.salidas[0].id))), quitar);
    const trama = t.e.querySelector<HTMLElement>('.trama')!;
    void ponerFoto(trama.querySelector('img')!, t.salidas[0], t.a).then(ok => { trama.hidden = !ok; }, () => {});
  } else g.replaceChildren(boton('Reintentar', () => { t.estado = 'cola'; cola.push(t); if (!tanda.includes(t)) tanda.push(t); pintar(t); void seguir(); }), quitar);
}

// ---- entrar archivos: botón, arrastrar, pegar o «Compartir» en Android ----
async function meter(archivos: Iterable<File>) {
  const r = await Promise.allSettled([...archivos].map(f => puente.registrar!(f)));
  recibir(r.flatMap(x => x.status === 'fulfilled' ? [x.value] : []));
  const mal = r.flatMap(x => x.status === 'rejected' ? [String(x.reason.message)] : []);
  if (mal.length) avisar(...new Set(mal));
}
$('elegir').onclick = () => { if (puente.elegir) void puente.elegir().then(recibir, e => avisar(e.message)); else $('archivos').click(); };
$('archivos').onchange = () => { const i = $<HTMLInputElement>('archivos'); void meter([...i.files!]); i.value = ''; };
if (puente.registrar) {
  let dentro = 0;
  const soltar = (x: boolean) => { $('soltar').hidden = !x; if (!x) dentro = 0; };
  addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { dentro++; soltar(true); } });
  addEventListener('dragleave', () => { if (--dentro <= 0) soltar(false); });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); soltar(false); void meter(e.dataTransfer?.files ?? []); });
  addEventListener('paste', e => { if (e.clipboardData?.files.length) void meter(e.clipboardData.files); });
}

async function arrancar() {
  if (puente.movil) $('titular').innerHTML = 'Elige<br>archivos'; else $('tirador').hidden = false;
  $<HTMLInputElement>('archivos').accept = EXTENSIONES.map(x => '.' + x).join();
  const s = await puente.estado();
  player = s.player;
  oficina = s.oficina;
  void puente.grafica?.().then(g => { grafica = g; for (const x of document.querySelectorAll('.ficha form')) x.dispatchEvent(new Event('change')); });
  const carpeta = (c: string) => { $('carpeta').firstElementChild!.textContent = `Se guarda en ${c}`; };
  carpeta(s.carpeta);
  $('carpeta').hidden = false;
  $('cambiar').hidden = !puente.cambiarCarpeta;
  $('cambiar').onclick = () => void puente.cambiarCarpeta!().then(c => { if (c) carpeta(c); });
  $('catalogo').querySelector('tbody')!.append(...(Object.keys(NOMBRES) as Familia[]).flatMap(f => {
    const de = admitidos().filter(x => familia(x) === f && salidas(x, oficina).length);
    if (!de.length) return [];
    const tr = crear('tr'), a = [...new Set(de.flatMap(x => salidas(x, oficina).flatMap(g => g.formatos)))], n = NOMBRES[f][1];
    tr.append(crear('th', '', n[0].toUpperCase() + n.slice(1)), crear('td', '', `${de.join(' ')} → ${a.join(' ')}`));
    return [tr];
  }));
  const mirar = () => void puente.compartidos().then(e => { if (e.length) recibir(e); });
  puente.alLlegar?.(mirar);
  (window as unknown as { mirarCompartidos: unknown }).mirarCompartidos = mirar;   // la llama Kotlin cuando llega algo con la app ya abierta
  mirar();
  contarNovedades(s.usada);
  $('version').firstElementChild!.textContent = `Versión ${s.version}. ${puente.movil ? 'Las nuevas se bajan solas con wifi.' : 'Se actualiza sola.'}`;
  $('version').hidden = false;
  const buscar = $('version').querySelector('button')!;
  buscar.onclick = async () => {
    buscar.disabled = true;
    avisar(await (puente.buscar?.() ?? mirarVersion()).catch(e => (e as Error).message));
    buscar.disabled = false;
  };
  const HORA = 3_600_000, otra = () => void mirarVersion().then(() => 6 * HORA, () => HORA / 6).then(espera => { if (puente.movil) setTimeout(otra, espera); });
  otra();   // en el ordenador, quien insiste es src/actualizar.ts
  puente.alHaberVersion?.(() => void mirarVersion());
}

// ---- versión nueva: se baja por detrás, sin gastar datos sin permiso, y se instala cuando tú digas ----
let bajando = '';
async function mirarVersion(): Promise<string> {
  if (bajando) return `Bajando la ${bajando}. Te aviso cuando esté.`;
  const n = await puente.novedad();
  if (!n) return 'Tienes la última versión.';
  if (puente.bajar && !n.lista && !n.conDatos) { void bajarVersion(n).catch(() => {}); return `Bajando la ${n.version}. Te aviso cuando esté.`; }
  pintarVersion(n);
  return `Hay versión nueva: ${n.version}. La tienes arriba.`;
}
async function bajarVersion(n: Nueva, alAvanzar: Avance = () => {}) {
  if (bajando) return;
  bajando = n.version;
  try { await puente.bajar!(alAvanzar); n.lista = true; } finally { bajando = ''; pintarVersion(n); }
}
function pintarVersion(n: Nueva) {
  const lista = n.lista || !puente.bajar;
  $('novedad').querySelector('p')!.textContent = !lista ? `Hay versión nueva: ${n.version} (${peso(n.bytes ?? 0)})` : puente.movil ? `Versión ${n.version} lista.` : `Hay versión nueva: ${n.version}${n.sola ? '. Se instala sola al cerrar' : ''}`;
  const b = boton(!lista ? 'Descargar' : puente.movil ? 'Instalar' : 'Actualizar', () => {
    if (lista && (enMarcha || cola.length)) return avisar('Espera a que acabe la conversión y vuelve a darle');
    b.disabled = !lista || !puente.movil;
    (lista ? puente.actualizar().finally(() => { b.disabled = false; }) : bajarVersion(n, p => { b.textContent = `Bajando ${p} %`; })).catch(e => avisar((e as Error).message));
  });
  $('novedad').querySelector('button')!.replaceWith(b);
  try {
    pintarNovedades('novedad', JSON.parse(n.notas ?? '[]'), NOVEDADES[0].n);
  } catch { /* sin la lista, el aviso vale igual */ }
  $('novedad').hidden = false;
}

// ---- novedades: lo que trae la versión que viene, y una vez tras actualizar lo que trae esta ----
/** Lo posterior a `vista`, que en este aparato puede no ser nada */
function pintarNovedades(donde: string, lista: Novedades, vista: number): boolean {
  const lineas = lista.filter(x => x.n > vista).slice(0, 3).flatMap(x => x[puente.movil ? 'movil' : 'pc'] ?? []), ul = $(donde).querySelector('ul')!;
  ul.replaceChildren(...lineas.map(l => crear('li', '', String(l))));
  return !(ul.hidden = !lineas.length);
}
function contarNovedades(usada: boolean) {
  const ultima = NOVEDADES[0].n;
  let vista = 0;   // las versiones de antes de este mensaje no apuntaban nada
  try {
    if (localStorage.novedades == null && !usada) localStorage.novedades = ultima;   // recién instalada: para quien empieza todo es nuevo
    vista = +(localStorage.novedades ?? 0);
  } catch { return; }
  if (!pintarNovedades('nuevo', NOVEDADES, vista)) return;
  $('nuevo').querySelector('button')!.onclick = () => { localStorage.novedades = ultima; $('nuevo').hidden = true; };
  $('nuevo').hidden = false;
}
void arrancar();
