// Lo que se le hace a un PDF sin dejar de ser PDF: juntar, sacar páginas, comprimir y la contraseña. Aquí, las preguntas; el trabajo, en obrero-qpdf.ts
import type { Calidad } from './formatos';

export type Orden =
  | { que: 'juntar' }
  | { que: 'paginas'; modo: 'solo' | 'quitar' | 'sueltas'; paginas: string }
  | { que: 'comprimir'; calidad: Calidad }
  | { que: 'cerrar' | 'abrir'; clave: string };
export const ORDENES: Record<string, [texto: string, boton: string]> = {
  juntar: ['Juntar en uno', 'Juntar'], paginas: ['Separar páginas', 'Separar'], comprimir: ['Comprimir', 'Comprimir'],
  cerrar: ['Poner contraseña', 'Poner contraseña'], abrir: ['Quitar contraseña', 'Quitar contraseña'],
};

/** «1-3, 5, 8-» → tramos, en el orden pedido. Sin final: hasta la última. null si no se entiende */
export function tramos(t: string): [desde: number, hasta: number][] | null {
  const r: [number, number][] = [];
  for (const x of t.split(/[,;\s]+(?![-–])(?<![-–]\s*)/).map(x => x.replace(/\s/g, '')).filter(Boolean)) {
    const m = /^(\d+)(?:([-–])(\d*))?$/.exec(x), d = m ? +m[1] : 0, h = !m ? 0 : !m[2] ? d : m[3] ? +m[3] : Infinity;
    if (!d || h < d) return null;
    r.push([d, h]);
  }
  return r;
}

type Grupo = (titulo: string, opciones: HTMLElement[]) => HTMLFieldSetElement;
type Opcion = (nombre: string, valor: string, texto: string, puesta: boolean) => HTMLElement;
export class SeguirPdf<S extends { ent: { nombre: string } }> {
  e = document.createElement('div');
  private lista = document.createElement('ol');
  private hojas: HTMLInputElement;
  private clave: HTMLInputElement;
  private partes: Record<string, HTMLElement[]>;
  /** `sueltos` es el de la ficha: ordenar la lista lo ordena a él */
  constructor(private sueltos: S[], antes: FormData, grupo: Grupo, opcion: Opcion, private boton: (t: string, f: () => void) => HTMLButtonElement) {
    const campo = (nombre: string, pista: string, titulo: string) => {
      const i = document.createElement('input'), l = document.createElement('label');
      Object.assign(i, { name: nombre, placeholder: pista, autocomplete: 'off', spellcheck: false, autocapitalize: 'off', value: antes.get(nombre) ?? '' });
      l.className = 'campo';
      l.append(titulo, i);
      return [l, i] as const;
    };
    const elegir = (nombre: string, titulo: string, opciones: string[][], puesta: string) => grupo(titulo, opciones.map(([v, t]) => opcion(nombre, v, t, v === (antes.get(nombre) ?? puesta))));
    const nota = (t: string) => Object.assign(document.createElement('p'), { className: 'nota', textContent: t });
    const [l1, hojas] = campo('hojas', '1-3, 5, 8-', 'Páginas'), [l2, clave] = campo('clave', '', 'Contraseña');
    this.hojas = hojas;
    this.clave = clave;
    this.lista.className = 'orden';
    const modo = elegir('modo', 'Qué hago con ellas', [['solo', 'Solo esas'], ['quitar', 'Todas menos esas'], ['sueltas', 'Un PDF por página']], 'solo');
    this.partes = {
      juntar: [this.lista],
      paginas: [l1, modo],
      comprimir: [elegir('apretar', 'Fotos de dentro', [['alta', 'Casi iguales'], ['media', 'Bien'], ['ligera', 'Que pese poco']], 'media')],
      cerrar: [l2, nota('Apúntala: si la olvidas, nadie puede abrirlo, yo tampoco.')],
      abrir: [l2, nota('Hace falta saberla. Si se abre sin ella pero no deja imprimir o copiar, déjala vacía.')],
    };
    this.e.append(...new Set(Object.values(this.partes).flat()));
    this.e.onchange = () => this.pistas();
    this.ordenar();
    this.pistas();
  }
  private get modo() { return this.e.querySelector<HTMLInputElement>('[name=modo]:checked')!.value as 'solo' | 'quitar' | 'sueltas'; }
  private pistas() { this.hojas.placeholder = this.modo === 'sueltas' ? 'todas' : '1-3, 5, 8-'; }
  private ordenar() {
    this.lista.replaceChildren(...this.sueltos.map((s, i) => {
      const li = document.createElement('li'), n = document.createElement('span'), mover = (a: number, t: string, titulo: string) => {
        const b = this.boton(t, () => { [this.sueltos[i], this.sueltos[a]] = [this.sueltos[a], this.sueltos[i]]; this.ordenar(); (this.lista.children[a].querySelector('button:not(:disabled)') as HTMLElement).focus(); });
        b.setAttribute('aria-label', `${titulo} ${s.ent.nombre}`);
        b.disabled = a < 0 || a >= this.sueltos.length;
        return b;
      };
      n.textContent = `${i + 1}. ${s.ent.nombre}`;
      li.append(n, mover(i - 1, '↑', 'Subir'), mover(i + 1, '↓', 'Bajar'));
      return li;
    }));
  }
  /** Enseña solo lo de esta orden. '' : nada */
  mostrar(que: string) {
    for (const x of this.e.children) (x as HTMLElement).hidden = !this.partes[que]?.includes(x as HTMLElement);
    this.e.hidden = !que;
  }
  /** Un texto: lo que está mal */
  orden(que: string): Orden | string {
    const clave = this.clave.value, paginas = this.hojas.value.trim(), calidad = this.e.querySelector<HTMLInputElement>('[name=apretar]:checked')!.value as Calidad;
    if (que === 'cerrar' && !clave.trim()) return 'Escribe la contraseña que quieres ponerle';
    if (que === 'cerrar' && new TextEncoder().encode(clave).length > 127) return 'Esa contraseña es demasiado larga';
    if (que === 'cerrar' || que === 'abrir') return { que, clave };
    if (que === 'comprimir') return { que, calidad };
    if (que === 'juntar') return { que };
    if (!tramos(paginas)) return 'No entiendo esas páginas. Escríbelas como 1-3, 5, 8-';
    if (!paginas && this.modo !== 'sueltas') return 'Escribe qué páginas, como 1-3, 5, 8-';
    return { que: 'paginas', modo: this.modo, paginas };
  }
}
