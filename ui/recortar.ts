// El apartado «Recortar» de vídeos y audios: un reproductor para no ir a ciegas, y los tiempos también a mano
import type { Entrada } from './puente';

/** En segundos. `hasta` 0: hasta el final */
export interface Corte { desde: number; hasta: number }

/** 83, 1:23, 1:02:03,5 → segundos. null si no se entiende */
export function segundos(t: string): number | null {
  const m = /^\s*(?:(?:(\d+):)?(\d+):)?(\d+(?:[.,]\d+)?)\s*$/.exec(t);
  return m ? +(m[1] ?? 0) * 3600 + +(m[2] ?? 0) * 60 + +m[3].replace(',', '.') : null;
}
export function reloj(s: number): string {
  s = Math.round(s * 10) / 10;
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = Math.round((s % 60) * 10) / 10;
  const dos = (n: number | string) => String(n).padStart(2, '0');
  return `${h ? `${h}:${dos(m)}` : m}:${dos(Math.floor(r))}${r % 1 ? ',' + Math.round(r % 1 * 10) : ''}`;
}

export class Recortar {
  e = document.createElement('details');
  private medio: HTMLMediaElement;
  private campos: [HTMLInputElement, HTMLInputElement];
  constructor(private ent: Entrada, video: boolean, boton: (t: string, f: () => void) => HTMLButtonElement, private cambia: () => void) {
    this.e.className = 'recortar';
    this.e.innerHTML = `<summary>Recortar</summary>
      <${video ? 'video playsinline' : 'audio'} controls controlslist="nodownload nofullscreen noremoteplayback noplaybackrate" disablepictureinpicture preload="metadata" hidden></${video ? 'video' : 'audio'}>
      <div class="tiempos"><label>Desde<input name="desde" placeholder="0:00"></label><label>Hasta<input name="hasta" placeholder="final"></label></div>`;
    const m = this.medio = this.e.querySelector('video, audio')!, [d, h] = this.campos = [...this.e.querySelectorAll('input')] as [HTMLInputElement, HTMLInputElement];
    for (const c of this.campos) { c.autocomplete = 'off'; c.title = 'Minutos y segundos, como 1:23, o segundos sueltos'; c.oninput = cambia; }
    const pon = (c: HTMLInputElement, v: number) => { c.value = reloj(v); cambia(); };
    const mandos = document.createElement('div');
    mandos.className = 'grupo';
    mandos.hidden = true;
    let parar = 0;
    mandos.append(boton('Desde aquí', () => pon(d, m.currentTime)), boton('Hasta aquí', () => pon(h, m.currentTime)),
      boton(video ? 'Ver el trozo' : 'Oír el trozo', () => { const c = this.corte; if (!c || typeof c === 'string') return void m.play(); m.currentTime = c.desde; parar = c.hasta; void m.play(); }),
      boton('Entero', () => { d.value = h.value = ''; cambia(); }));
    m.ontimeupdate = () => { if (parar && m.currentTime >= parar) { m.pause(); parar = 0; } };
    m.onpause = () => { parar = 0; };
    m.onloadedmetadata = () => { if (video && !(m as HTMLVideoElement).videoWidth) return m.onerror!(''); m.hidden = mandos.hidden = false; if (isFinite(m.duration)) h.placeholder = reloj(m.duration); };
    m.onerror = () => { m.hidden = mandos.hidden = true; };   // hay formatos que aquí no se ven: quedan los tiempos a mano
    this.e.append(mandos);
    this.e.ontoggle = () => { if (this.e.open && !m.src) m.src = '/entrada/' + this.ent.id; if (!this.e.open) m.pause(); };
  }
  /** null: entero. Un texto: lo que está mal */
  get corte(): Corte | null | string {
    const [d, h] = this.campos.map(c => c.value.trim() ? segundos(c.value) : 0);
    if (d === null || h === null) return 'No entiendo ese tiempo. Escríbelo como 1:23';
    if (this.campos[1].value.trim() && h <= d) return 'El final del recorte tiene que ir después del principio';
    const fin = this.medio.duration;
    if (isFinite(fin) && d >= fin) return `Solo dura ${reloj(fin)}`;
    return d || h ? { desde: d, hasta: h } : null;
  }
  /** Lo que se lee con el apartado cerrado */
  titulo() {
    const c = this.corte;
    this.e.querySelector('summary')!.textContent = 'Recortar' + (c && typeof c === 'object' ? `: de ${reloj(c.desde)} ${c.hasta ? 'a ' + reloj(c.hasta) : 'al final'}` : '');
  }
  soltar() { this.medio.onerror = null; this.medio.removeAttribute('src'); this.medio.load(); }
}
