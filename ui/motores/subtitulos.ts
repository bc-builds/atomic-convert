import { aBytes, aTexto } from './comun';

interface Linea { ini: number; fin: number; texto: string }
const seg = (s: string) => s.trim().replace(',', '.').split(':').reduce((t, x) => t * 60 + parseFloat(x), 0);
const reloj = (s: number, coma: string, dec = 3) => {
  const u = 10 ** dec, t = Math.round(s * u), p = (n: number) => String(n).padStart(2, '0');
  return `${dec === 2 ? Math.floor(t / u / 3600) : p(Math.floor(t / u / 3600))}:${p(Math.floor(t / u / 60) % 60)}:${p(Math.floor(t / u) % 60)}${coma}${String(t % u).padStart(dec, '0')}`;
};
function leer(t: string, de: string): Linea[] {
  t = t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (de === 'ass') return t.split('\n').filter(l => l.startsWith('Dialogue:')).map(l => {
    const c = l.slice(9).split(',');
    return { ini: seg(c[1]), fin: seg(c[2]), texto: c.slice(9).join(',')
      .replace(/\{[^}]*\\i1[^}]*\}/g, '<i>').replace(/\{[^}]*\\i0?[^}\w]*\}/g, '</i>').replace(/\{[^}]*\}/g, '').replace(/\\N|\\n/g, '\n').replace(/\\h/g, ' ') };
  }).sort((a, b) => a.ini - b.ini);
  return t.split(/\n{2,}/).flatMap(b => {
    const l = b.split('\n'), i = l.findIndex(x => x.includes('-->'));
    if (i < 0) return [];
    const [ini, fin] = l[i].split('-->');
    return [{ ini: seg(ini), fin: seg(fin.trim().split(/\s/)[0]), texto: l.slice(i + 1).join('\n').replace(/<\/?(?![ibu]>)[^>]*>/g, '') }];
  });
}
export function subtitulos(b: Uint8Array, de: string, a: string): Uint8Array {
  const l = leer(aTexto(b), de).filter(x => x.texto.trim() && x.fin >= x.ini);
  if (!l.length) throw Error('No encuentro ningún subtítulo dentro.');
  if (a === 'srt') return aBytes(l.map((x, i) => `${i + 1}\n${reloj(x.ini, ',')} --> ${reloj(x.fin, ',')}\n${x.texto}\n`).join('\n'));
  if (a === 'vtt') return aBytes('WEBVTT\n\n' + l.map(x => `${reloj(x.ini, '.')} --> ${reloj(x.fin, '.')}\n${x.texto}\n`).join('\n'));
  if (a === 'txt') return aBytes(l.map(x => x.texto.replace(/<[^>]*>/g, '')).join('\n') + '\n');
  return aBytes(`[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\n\n[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,64,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,50,1

[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`
    + l.map(x => `Dialogue: 0,${reloj(x.ini, '.', 2)},${reloj(x.fin, '.', 2)},Default,,0,0,0,,${x.texto.replace(/<([ibu])>/g, '{\\$11}').replace(/<\/([ibu])>/g, '{\\$10}').replace(/\n/g, '\\N')}`).join('\n') + '\n');
}
