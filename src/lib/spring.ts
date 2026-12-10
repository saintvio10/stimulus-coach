/**
 * Federn & Schwung nach Apples „Designing Fluid Interfaces“ (WWDC 2018), fürs Web übersetzt:
 * - Feder mit Dämpfungsgrad (1 = kein Überschwingen) und „Response“ (Sekunden) statt fester Dauer
 * - Übergabe der Fingergeschwindigkeit an die Feder (keine Naht zwischen Ziehen und Animation)
 * - Schwung-Projektion: das Ziel wird dort gewählt, wo die Geste „hinwill“, nicht wo sie losgelassen wurde
 * - Gummiband am Rand statt hartem Stopp
 * Die Feder wird als CSS-`linear()`-Kurve erzeugt (Safari ≥ 17.2); ältere Browser bekommen eine ähnliche Bézier-Kurve.
 */

export type SpringOpts = {
  /** 1 = kritisch gedämpft (Standard), < 1 = leichtes Überschwingen (nur nach Schwung) */
  damping?: number;
  /** wie schnell das Ziel erreicht wird, in Sekunden (keine Dauer!) */
  response?: number;
  /** Anfangsgeschwindigkeit in px/s in Richtung des Ziels (positiv = zum Ziel hin) */
  velocity?: number;
  /** verbleibende Strecke in px (für die Normierung der Geschwindigkeit) */
  distance?: number;
};

let linearOk: boolean | null = null;
/** nur für Tests: Unterstützung von CSS-linear() vorgeben (null = neu prüfen) */
export function __setLinearSupport(v: boolean | null) {
  linearOk = v;
}
function supportsLinear() {
  if (linearOk == null) {
    try {
      linearOk = typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', 'linear(0, 0.5 50%, 1)');
    } catch {
      linearOk = false;
    }
  }
  return linearOk;
}

/** Position 0→1 einer Feder zum Zeitpunkt t (s); v0 = normierte Anfangsgeschwindigkeit (1/s) */
function springAt(t: number, z: number, w: number, v0: number) {
  if (z < 1) {
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w - v0) / wd) * Math.sin(wd * t));
  }
  return 1 + Math.exp(-w * t) * (-1 + (v0 - w) * t);
}

/**
 * CSS-Übergang für eine Feder. Liefert `easing` (für transition/animation) und `ms` (bis die Bewegung optisch ruht).
 * `ms` endet, sobald die Abweichung unter 0,5 % fällt und dort bleibt.
 */
export function spring(opts: SpringOpts = {}): { easing: string; ms: number } {
  const z = Math.max(0.3, Math.min(1, opts.damping ?? 1));
  const response = Math.max(0.1, opts.response ?? 0.35);
  const w = (2 * Math.PI) / response;
  const dist = Math.abs(opts.distance ?? 0);
  const v0 = dist > 1 && opts.velocity ? Math.max(-40, Math.min(40, opts.velocity / dist)) : 0;
  // Ruhezeitpunkt suchen
  const dt = 1 / 240;
  let settle = 0;
  for (let t = 0; t < 3; t += dt) if (Math.abs(1 - springAt(t, z, w, v0)) > 0.005) settle = t + dt;
  settle = Math.max(0.12, Math.min(1.5, settle));
  const ms = Math.round(settle * 1000);
  if (!supportsLinear()) {
    // Annäherung: starker Anfangsschub bei Schwung, sanftes Auslaufen
    const k = Math.min(0.9, Math.max(0.2, 0.25 + v0 / 25));
    return { easing: `cubic-bezier(${(k / 3).toFixed(3)}, ${Math.min(1, k * 1.6).toFixed(3)}, 0.25, 1)`, ms };
  }
  const n = 36;
  const pts: string[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * settle;
    const y = i === n ? 1 : springAt(t, z, w, v0);
    pts.push(+y.toFixed(4) + '');
  }
  return { easing: `linear(${pts.join(', ')})`, ms };
}

/** Wohin eine Geste mit dieser Geschwindigkeit (px/s) auslaufen würde – Apples Projektionsformel (wie Scroll-Abbremsung) */
export function project(velocity: number, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Gummiband: je weiter über den Rand, desto weniger folgt das Element (Apple-Formel, c ≈ 0,55) */
export function rubberband(overshoot: number, dimension: number, constant = 0.55) {
  const s = Math.sign(overshoot);
  const o = Math.abs(overshoot);
  return (s * (o * dimension * constant)) / (dimension + constant * o);
}

/** Aktuelle, sichtbare Verschiebung eines Elements (auch mitten in einer laufenden Animation) */
export function liveTranslate(el: HTMLElement | null): { x: number; y: number } {
  if (!el) return { x: 0, y: 0 };
  const tf = getComputedStyle(el).transform;
  if (!tf || tf === 'none') return { x: 0, y: 0 };
  try {
    const m = new DOMMatrixReadOnly(tf);
    return { x: m.m41, y: m.m42 };
  } catch {
    return { x: 0, y: 0 };
  }
}

/** Geschwindigkeit aus den letzten Bewegungen (≈ 100 ms), in px/s – robuster als nur das letzte Ereignis-Paar */
export class Velocity {
  private s: { p: number; t: number }[] = [];
  reset(p = 0) {
    this.s = [{ p, t: performance.now() }];
  }
  push(p: number) {
    const t = performance.now();
    this.s.push({ p, t });
    while (this.s.length > 2 && t - this.s[0].t > 100) this.s.shift();
  }
  get() {
    if (this.s.length < 2) return 0;
    const a = this.s[0];
    const b = this.s[this.s.length - 1];
    // Finger stand vor dem Loslassen still → kein Schwung
    if (performance.now() - b.t > 80) return 0;
    const dt = b.t - a.t;
    return dt > 0 ? ((b.p - a.p) / dt) * 1000 : 0;
  }
}

/** Transition-String für eine Feder, optional mit Deckkraft */
export function springTransition(props: string[], s: { easing: string; ms: number }) {
  return props.map((p) => `${p} ${s.ms}ms ${s.easing}`).join(', ');
}
