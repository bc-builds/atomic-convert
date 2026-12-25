// Qué se puede convertir en qué. Todo lo que ofrece la app sale de aquí.
export type Familia = 'imagen' | 'video' | 'audio' | 'documento' | 'presentacion' | 'hoja' | 'datos' | 'subtitulo' | 'comprimido' | 'fuente';
export type Calidad = 'alta' | 'media' | 'ligera';
export interface Grupo { titulo: string; formatos: string[] }

export const NOMBRES: Record<Familia, [uno: string, varios: string]> = {
  imagen: ['imagen', 'imágenes'], video: ['vídeo', 'vídeos'], audio: ['audio', 'audios'], documento: ['documento', 'documentos'],
  presentacion: ['presentación', 'presentaciones'], hoja: ['hoja de cálculo', 'hojas de cálculo'], datos: ['archivo de datos', 'archivos de datos'],
  subtitulo: ['subtítulo', 'subtítulos'], comprimido: ['comprimido', 'comprimidos'], fuente: ['fuente', 'fuentes'],
};

const lista = (s: string) => s.split(' ');
export const CRUDAS = lista('cr2 cr3 nef arw dng orf rw2 raf pef srw');   // fotos en bruto de cámara
const ENTRADAS: Record<Familia, string[]> = {
  imagen: [...lista('png jpg webp avif heic gif tiff bmp ico svg psd jxl jp2 tga dds exr hdr xcf'), ...CRUDAS],
  video: lista('mp4 mkv webm mov avi m4v wmv flv mpg ts mts 3gp ogv vob'),
  audio: lista('mp3 m4a wav flac ogg opus aac wma aiff amr ac3 mka m4b caf'),
  documento: lista('pdf docx odt md html txt epub doc rtf'),
  presentacion: lista('pptx ppt odp'),
  hoja: lista('xlsx xls ods csv tsv xlsm'),
  datos: lista('json yaml xml'),
  subtitulo: lista('srt vtt ass'),
  comprimido: lista('zip rar 7z tar tar.gz tar.bz2 tar.xz gz bz2 xz iso cab'),
  fuente: lista('ttf otf woff woff2'),
};
const ALIAS: Record<string, string> = { jpeg: 'jpg', jfif: 'jpg', jpe: 'jpg', tif: 'tiff', heif: 'heic', hif: 'heic', j2k: 'jp2', htm: 'html', xhtml: 'html',
  markdown: 'md', yml: 'yaml', mpeg: 'mpg', m2ts: 'mts', qt: 'mov', oga: 'ogg', aif: 'aiff', ssa: 'ass', tgz: 'tar.gz', tbz2: 'tar.bz2', txz: 'tar.xz', text: 'txt', log: 'txt' };

export function extension(nombre: string): string {
  const n = nombre.toLowerCase(), doble = /\.(tar\.(?:gz|bz2|xz))$/.exec(n)?.[1];
  if (doble) return doble;
  const e = /\.([a-z0-9]+)$/.exec(n)?.[1] ?? '';
  return ALIAS[e] ?? e;
}
export const sinExtension = (nombre: string) => nombre.replace(/\.tar\.(gz|bz2|xz)$|\.[^.]+$/i, '') || nombre;
export const familia = (ext: string) => (Object.keys(ENTRADAS) as Familia[]).find(f => ENTRADAS[f].includes(ext)) ?? null;
export const admitidos = () => Object.values(ENTRADAS).flat();

/** Las que se ven en el nombre, alias incluidos: jpeg, tif, gz… */
export const EXTENSIONES = [...new Set([...admitidos(), ...Object.keys(ALIAS)].map(x => x.split('.').pop()!))].filter(x => !['log', 'text'].includes(x));

/** Solo LibreOffice sabe abrirlos (en el ordenador, si está instalado) */
export const SOLO_OFICINA = lista('doc rtf pptx ppt odp');
const OFICINA_ESCRIBE = lista('doc docx odt rtf');

/** Destinos con sentido para una extensión, agrupados. Vacío: con lo que hay instalado no se puede. */
export const salidas = (ext: string, oficina: boolean) => grupos(ext, oficina).map(x => ({ ...x, formatos: x.formatos.filter(y => y !== ext) })).filter(x => x.formatos.length);

function grupos(ext: string, oficina: boolean): Grupo[] {
  const f = familia(ext);
  if (!f || (SOLO_OFICINA.includes(ext) && !oficina)) return [];
  const g = (titulo: string, s: string): Grupo => ({ titulo, formatos: lista(s) });
  return {
    imagen: () => [g('Imagen', 'jpg png webp avif gif tiff bmp ico jxl'), g('Documento', 'pdf'), ...(ext === 'gif' ? [g('Vídeo', 'mp4 webm mov')] : [])],
    video: () => [g('Vídeo', 'mp4 mkv webm mov avi gif'), g('Solo el audio', 'mp3 m4a wav flac ogg opus')],
    audio: () => [g('Audio', 'mp3 m4a wav flac ogg opus aiff')],
    documento: () => ext === 'pdf' ? [g('Documento', 'docx txt md html epub'), g('Una imagen por página', 'jpg png')]
      : [g('Documento', 'pdf docx html md txt epub'), ...(oficina && OFICINA_ESCRIBE.includes(ext) ? [g('Con LibreOffice', 'odt rtf')] : [])],
    presentacion: () => [g('Presentación', 'pdf pptx odp')],
    hoja: () => [g('Hoja', 'xlsx ods csv tsv'), g('Datos', 'json yaml xml'), g('Documento', 'pdf html')],
    datos: () => [g('Datos', 'json yaml xml'), g('Hoja', 'csv xlsx')],
    subtitulo: () => [g('Subtítulos', 'srt vtt ass txt')],
    comprimido: () => [g('Comprimido', 'zip 7z tar tar.gz')],
    fuente: () => [g('Fuente', ext === 'otf' ? 'woff2 woff' : 'ttf woff2 woff')],
  }[f]();
}

/** Destinos comunes a varios archivos de la misma familia */
export function salidasComunes(exts: string[], oficina: boolean): Grupo[] {
  const unicas = [...new Set(exts)], todas = unicas.map(e => grupos(e, oficina));
  // en un lote mezclado vale convertir todo a uno de los formatos que ya hay
  const vale = (x: string) => !(unicas.length === 1 && x === unicas[0]) && todas.every(t => t.some(g => g.formatos.includes(x)));
  const f = familia(unicas[0])!, sale = (x: string) => todas[0].some(g => g.formatos.includes(x));
  const propio = unicas.length === 1 && (conCalidad(unicas[0], f) || ((f === 'imagen' || (exts.length === 1 && recortable(f))) && sale(unicas[0]))) ? [{ titulo: MISMO, formatos: unicas }] : [];
  // con un PDF se pueden hacer cosas sin que deje de serlo
  if (unicas.length === 1 && unicas[0] === 'pdf') propio.push({ titulo: 'Sigue en PDF', formatos: lista(exts.length > 1 ? 'pdf:juntar pdf:comprimir pdf:cerrar pdf:abrir' : 'pdf:paginas pdf:comprimir pdf:cerrar pdf:abrir') });
  return [...todas[0].map(g => ({ ...g, formatos: g.formatos.filter(vale) })).filter(g => g.formatos.length), ...propio];
}
/** Un mp4 que siga siendo mp4 pero no pase de tantos MB, o recortado, o más pequeño */
export const MISMO = 'Mismo formato';
/** Encoger una imagen: a tantos píxeles de ancho, a tantos de lado largo o a un tanto por ciento. Nunca agranda */
export interface Medida { que: 'ancho' | 'largo' | 'pct'; n: number }
export const recortable = (f: Familia) => f === 'video' || f === 'audio';

/** Formatos que pierden algo al guardar, donde elegir calidad cambia el resultado */
export const conCalidad = (a: string, f: Familia) => lista('jpg webp avif jxl mp4 mkv webm mov avi mp3 m4a ogg opus').includes(a) && f !== 'documento'
  || (a === 'gif' && f === 'video');

/** Los nombres engañan (un .png que es un JPG): lo que dicen los primeros bytes de las imágenes corrientes */
export function olfatear(b: Uint8Array): string | null {
  const t = String.fromCharCode(...b.subarray(0, 16));
  if (t.startsWith('\x89PNG')) return 'png';
  if (t.startsWith('\xff\xd8\xff')) return 'jpg';
  if (t.startsWith('GIF8')) return 'gif';
  if (t.startsWith('RIFF') && t.slice(8, 12) === 'WEBP') return 'webp';
  if (t.startsWith('8BPS')) return 'psd';
  if (t.startsWith('BM')) return 'bmp';
  if (/^(II\*\0|MM\0\*)/.test(t)) return 'tiff';
  if (t.slice(4, 8) === 'ftyp') return /^avi[fs]/.test(t.slice(8)) ? 'avif' : /^(hei|hev|mif|msf)/.test(t.slice(8)) ? 'heic' : null;
  return null;
}
