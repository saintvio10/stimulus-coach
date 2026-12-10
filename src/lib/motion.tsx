import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/** „Bewegung reduzieren“ in den iPhone-Einstellungen → keine Animationen */
export function reducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Zustandswechsel als fließender Übergang (View Transitions, iOS 18+/Chrome). Elemente mit gleichem
 * `view-transition-name` gleiten von der alten an die neue Stelle; sonst kurzes Überblenden. Ohne Unterstützung: sofort.
 */
export function withTransition(update: () => void) {
  type VT = { ready?: Promise<unknown>; finished?: Promise<unknown>; updateCallbackDone?: Promise<unknown> };
  const d = document as Document & { startViewTransition?: (cb: () => void) => VT };
  if (!d.startViewTransition || reducedMotion() || document.visibilityState !== 'visible') return update();
  try {
    const t = d.startViewTransition(() => flushSync(update));
    // folgt ein Übergang direkt auf den nächsten, wird der erste übersprungen – das ist kein Fehler
    t?.ready?.catch(() => {});
    t?.finished?.catch(() => {});
    t?.updateCallbackDone?.catch(() => {});
  } catch {
    update();
  }
}

/** true ab dem ersten Bild nach dem Einblenden – Ringe und Balken starten bei 0 und füllen sich dann */
export function useAppeared(): boolean {
  const [on, setOn] = useState(() => typeof window === 'undefined' || reducedMotion());
  useEffect(() => {
    if (on) return;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setOn(true)));
    return () => cancelAnimationFrame(id);
  }, [on]);
  return on;
}

/** Zahl zählt beim Erscheinen von 0 (bzw. bei Änderungen vom alten Wert) zum Zielwert */
export function useCountUp(target: number, ms = 650): number {
  const [v, setV] = useState(() => (reducedMotion() ? target : 0));
  const from = useRef(v);
  useEffect(() => {
    if (reducedMotion() || !Number.isFinite(target)) {
      setV(target);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const x = a + (target - a) * e;
      setV(x);
      from.current = x;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

export function CountUp({ value, format = (x) => String(Math.round(x)), ms }: { value: number; format?: (x: number) => string; ms?: number }) {
  const v = useCountUp(value, ms);
  return <>{format(v)}</>;
}

/**
 * Listen-Einträge gleiten beim Umsortieren, Einfügen oder Entfernen an ihren neuen Platz (FLIP).
 * Kinder mit `data-flip="<id>"` werden verfolgt; gemessen relativ zum Container (Scrollen löst nichts aus).
 */
export function useFlip(ref: RefObject<HTMLElement | null>) {
  const prev = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const kids = Array.from(el.querySelectorAll<HTMLElement>(':scope > [data-flip]'));
    const next = new Map<string, { x: number; y: number }>();
    const animate = !reducedMotion() && prev.current.size > 0;
    for (const k of kids) {
      const id = k.dataset.flip!;
      const pos = { x: k.offsetLeft, y: k.offsetTop };
      next.set(id, pos);
      const p = prev.current.get(id);
      if (!animate) continue;
      if (p) {
        const dx = p.x - pos.x;
        const dy = p.y - pos.y;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) k.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
      } else k.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    prev.current = next;
  });
}
