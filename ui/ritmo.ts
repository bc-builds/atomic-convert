// Cuánto queda, por lo rápido que ha ido el último rato
const RATO = 30_000;

export class Ritmo {
  private puntos: [ms: number, pct: number][] = [];
  private fin = 0;
  apuntar(pct: number, ms = performance.now()) {
    const u = this.puntos.at(-1);
    if (u && pct < u[1]) { this.puntos = []; this.fin = 0; }   // ha vuelto a empezar: no cabía, o la gráfica no ha podido
    if (u && pct === u[1]) return;
    this.puntos.push([ms, pct]);
    while (this.puntos.length > 2 && ms - this.puntos[1][0] > RATO) this.puntos.shift();
    const [t0, p0] = this.puntos[0];
    if (ms - t0 < (pct < 2 ? 6000 : 3000)) return;   // al principio engaña
    const nuevo = ms + (100 - pct) * (ms - t0) / (pct - p0);
    this.fin = this.fin ? this.fin * .8 + nuevo * .2 : nuevo;   // sin dar bandazos
  }
  /** Vacío mientras no se sepa */
  queda(ms = performance.now()): string {
    if (!this.fin) return '';
    const s = Math.max(0, this.fin - ms) / 1000;
    if (s < 10) return 'Casi está';
    if (s < 55) return `Quedan ${Math.ceil(s / 10) * 10} s`;
    const m = Math.round(s / 60);
    if (m <= 1) return 'Queda 1 min';
    if (m < 60) return `Quedan ${m} min`;
    return `${m < 120 ? 'Queda' : 'Quedan'} ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  }
}
