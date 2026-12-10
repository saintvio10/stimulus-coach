import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useStore } from './store';
import { liveTranslate, project, rubberband, spring, springTransition, Velocity } from './spring';

/** Kurzes haptisches Signal (respektiert die Einstellung „Vibration“) */
export function haptic(pattern: number | number[] = 8) {
  try {
    if (useStore.getState().settings.vibrate === false) return;
    navigator.vibrate?.(pattern);
  } catch {
    /* ignore */
  }
}

/** Läuft gerade ein Zahlen-Wischen? (andere Gesten wie „Satz abhaken“ halten sich dann raus) */
export const gestureLock = { scrub: false };

/**
 * Zahl per senkrechtem Wischen ändern: hoch = mehr, runter = weniger (je `px` Pixel ein Schritt, mit leichter Vibration).
 * `hold` > 0: erst nach kurzem Gedrückthalten aktiv – normales Scrollen der Liste bleibt möglich.
 * `hold` = 0: sofort (das Element bekommt `touch-action: none`), Antippen funktioniert weiter.
 */
export function useScrub<T extends HTMLElement>(onStep: (d: 1 | -1) => void, opts: { hold?: number; px?: number; disabled?: boolean } = {}) {
  const { hold = 260, px = 22, disabled = false } = opts;
  const ref = useRef<T>(null);
  const cb = useRef(onStep);
  cb.current = onStep;
  const [active, setActive] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || disabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sx = 0,
      sy = 0,
      ly = 0,
      acc = 0,
      steps = 0;
    let pending = false;
    let on = false;
    const begin = () => {
      on = true;
      gestureLock.scrub = true;
      setActive(true);
      haptic(10);
    };
    const stop = () => {
      clearTimeout(timer);
      pending = false;
      if (on) {
        on = false;
        gestureLock.scrub = false;
        setActive(false);
      }
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return stop();
      const t = e.touches[0];
      if (document.activeElement === e.target) return; // Eingabefeld hat den Fokus → normales Tippen/Markieren
      sx = t.clientX;
      sy = ly = t.clientY;
      acc = 0;
      steps = 0;
      pending = true;
      if (hold > 0) timer = setTimeout(() => pending && begin(), hold);
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!on) {
        if (!pending) return;
        const dx = t.clientX - sx;
        const dy = t.clientY - sy;
        if (hold > 0) {
          // vor Ablauf der Haltezeit bewegt → normales Scrollen
          if (Math.abs(dx) > 8 || Math.abs(dy) > 8) stop();
          return;
        }
        if (Math.abs(dy) < 6 || Math.abs(dy) < Math.abs(dx)) {
          if (Math.abs(dx) > 10) stop();
          return;
        }
        begin();
        ly = t.clientY;
      }
      e.preventDefault();
      e.stopPropagation();
      acc += ly - t.clientY;
      ly = t.clientY;
      while (acc >= px) {
        acc -= px;
        steps++;
        cb.current(1);
        haptic(4);
      }
      while (acc <= -px) {
        acc += px;
        steps++;
        cb.current(-1);
        haptic(4);
      }
    };
    const end = (e: TouchEvent) => {
      const was = on;
      stop();
      // nach dem Wischen keinen Klick/Fokus auslösen
      if (was && (steps > 0 || hold > 0) && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: false });
    el.addEventListener('touchcancel', stop);
    return () => {
      stop();
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', stop);
    };
  }, [hold, px, disabled]);
  return { ref, active };
}

/** Langes Drücken (≈ 450 ms) – z. B. für Optionen. Bewegung bricht ab (Scrollen bleibt möglich). */
export function useLongPress<T extends HTMLElement>(onLong: () => void, opts: { ms?: number; disabled?: boolean } = {}) {
  const { ms = 450, disabled = false } = opts;
  const ref = useRef<T>(null);
  const cb = useRef(onLong);
  cb.current = onLong;
  const fired = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || disabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sx = 0,
      sy = 0;
    const start = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const t = e.target as HTMLElement;
      if (t.closest('input,textarea,select,[data-nolongpress]')) return;
      fired.current = false;
      sx = e.clientX;
      sy = e.clientY;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (gestureLock.scrub) return;
        fired.current = true;
        haptic(15);
        cb.current();
      }, ms);
    };
    const move = (e: PointerEvent) => {
      if (Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8) clearTimeout(timer);
    };
    const cancel = () => clearTimeout(timer);
    // der Klick nach einem langen Druck soll nichts zusätzlich auslösen
    const click = (e: MouseEvent) => {
      if (fired.current) {
        fired.current = false;
        e.stopPropagation();
        e.preventDefault();
      }
    };
    const ctx = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', start);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', cancel);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('pointerleave', cancel);
    el.addEventListener('click', click, true);
    el.addEventListener('contextmenu', ctx);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('pointerdown', start);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', cancel);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('pointerleave', cancel);
      el.removeEventListener('click', click, true);
      el.removeEventListener('contextmenu', ctx);
    };
  }, [ms, disabled]);
  return ref;
}

/**
 * Waagerecht wischen = Wert in Schritten ändern (z. B. Pausen-Timer ±15 s je ~56 px).
 * Gibt die Summe der aktuellen Geste zurück (für eine Anzeige wie „+30 s“). Senkrechtes Scrollen bleibt frei.
 */
export function useSwipeAdjust<T extends HTMLElement>(onAdjust: (delta: number) => void, opts: { step?: number; px?: number; disabled?: boolean } = {}) {
  const { step = 15, px = 56, disabled = false } = opts;
  const ref = useRef<T>(null);
  const cb = useRef(onAdjust);
  cb.current = onAdjust;
  const [sum, setSum] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [held, setHeld] = useState(false);
  const [curve, setCurve] = useState(() => spring({ response: 0.3 }));
  useEffect(() => {
    const el = ref.current;
    if (!el || disabled) return;
    let sx = 0,
      sy = 0,
      lock: 'h' | 'v' | null = null,
      applied = 0,
      id = -1,
      total = 0,
      moved = false;
    let clear: ReturnType<typeof setTimeout> | undefined;
    const vel = new Velocity();
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      sx = e.clientX;
      sy = e.clientY;
      lock = null;
      applied = 0;
      total = 0;
      moved = false;
      id = e.pointerId;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - sx;
      const dy = e.clientY - sy;
      if (!lock) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
        if (lock === 'h') {
          vel.reset(e.clientX);
          setHeld(true);
          try {
            el.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          clearTimeout(clear);
        }
      }
      if (lock !== 'h') return;
      moved = true;
      const want = Math.trunc(dx / px);
      if (want !== applied) {
        const d = (want - applied) * step;
        applied = want;
        total += d;
        cb.current(d);
        haptic(6);
        setSum(total);
      }
      vel.push(e.clientX);
      // sichtbares Nachgeben mit wachsendem Widerstand (Gummiband) – der Wert selbst springt in 15-s-Stufen
      setDragX(rubberband(dx, 160, 0.4));
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      if (lock === 'h') {
        const v = vel.get();
        setCurve(spring({ damping: Math.abs(v) > 300 ? 0.8 : 1, response: 0.3, velocity: -v, distance: 40 }));
      }
      setHeld(false);
      setDragX(0);
      if (lock === 'h') {
        clearTimeout(clear);
        clear = setTimeout(() => setSum(0), 700);
      }
      lock = null;
    };
    const click = (e: MouseEvent) => {
      if (moved) {
        moved = false;
        e.stopPropagation();
        e.preventDefault();
      }
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('click', click, true);
    return () => {
      clearTimeout(clear);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('click', click, true);
    };
  }, [step, px, disabled]);
  /** fertiger Stil fürs gezogene Element: folgt dem Finger, federt beim Loslassen zurück */
  const style: CSSProperties = { transform: dragX ? `translateX(${dragX}px)` : undefined, transition: held ? 'none' : springTransition(['transform'], curve) };
  return { ref, sum, dragX, style };
}

/**
 * Vollbild-Ansicht nach unten wischen = schließen (wie ein iOS-Sheet). Greift nur, wenn ganz oben gescrollt ist und
 * senkrecht nach unten gezogen wird; Zahlen-Wischer (`data-scrub`), Eingabefelder und `data-no-pull` bleiben unberührt.
 * Das Element folgt dem Finger; über die Schwelle (oder schnell gewischt) gleitet es raus und `onClose` wird aufgerufen.
 */
export function usePullToClose<T extends HTMLElement>(onClose: () => void, opts: { disabled?: boolean; threshold?: number } = {}) {
  const { disabled = false, threshold = 120 } = opts;
  const ref = useRef<T>(null);
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    const el = ref.current;
    if (!el || disabled) return;
    let sx = 0,
      sy = 0,
      dy = 0,
      base = 0,
      armed = false,
      decided = false,
      active = false,
      past = false,
      settling = false;
    const vel = new Velocity();
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const reset = (anim: boolean, v = 0, from = 0) => {
      if (anim) {
        // zurück mit Feder; nur nach Schwung leicht nachfedern
        const s = spring({ damping: Math.abs(v) > 300 ? 0.8 : 1, response: 0.3, velocity: -v, distance: from });
        el.style.transition = springTransition(['transform', 'border-radius'], s);
        settling = true;
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => (settling = false), s.ms);
      } else el.style.transition = '';
      el.style.transform = '';
      el.style.borderRadius = '';
    };
    const start = (e: TouchEvent) => {
      armed = false;
      if (e.touches.length !== 1 || el.scrollTop > 0) return;
      const tg = e.target as HTMLElement | null;
      if (tg?.closest('[data-scrub],input,textarea,select,[data-no-pull]')) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      dy = 0;
      base = 0;
      armed = true;
      decided = false;
      active = false;
      past = false;
      vel.reset(sy);
      // mitten im Zurückfedern gegriffen → an der sichtbaren Position weiterziehen
      if (settling) {
        base = Math.max(0, liveTranslate(el).y);
        clearTimeout(settleTimer);
        settling = false;
        el.style.transition = 'none';
        el.style.transform = `translateY(${base}px)`;
        decided = active = base > 0;
      }
    };
    const move = (e: TouchEvent) => {
      if (!armed) return;
      if (gestureLock.scrub) {
        armed = false;
        if (active) reset(true);
        return;
      }
      const dx = e.touches[0].clientX - sx;
      const rawY = e.touches[0].clientY - sy;
      if (!decided) {
        if (Math.abs(dx) < 8 && Math.abs(rawY) < 8) return;
        decided = true;
        if (rawY > 0 && rawY > Math.abs(dx) * 1.3 && el.scrollTop <= 0) active = true;
        else {
          armed = false;
          return;
        }
      }
      if (!active) return;
      e.preventDefault();
      vel.push(e.touches[0].clientY);
      const raw = base + rawY;
      dy = raw >= 0 ? raw : rubberband(raw, el.offsetHeight || 700);
      const d = Math.max(0, dy);
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
      el.style.borderRadius = `${Math.min(28, d / 4)}px ${Math.min(28, d / 4)}px 0 0`;
      const nowPast = d > threshold;
      if (nowPast !== past) {
        past = nowPast;
        if (nowPast) haptic(10);
      }
    };
    const end = () => {
      if (!armed || !active) {
        armed = false;
        return;
      }
      armed = active = false;
      const v = vel.get();
      const h = el.offsetHeight || 700;
      const projected = dy + project(v);
      if (dy > threshold || (dy > 24 && v > 0 && projected > Math.min(h * 0.5, threshold * 2.2))) {
        // raus mit der Fingergeschwindigkeit, ohne Naht
        const s = spring({ damping: 1, response: 0.3, velocity: Math.max(0, v), distance: h - dy });
        el.style.transition = springTransition(['transform'], s);
        el.style.transform = 'translateY(100%)';
        setTimeout(() => cb.current(), Math.min(s.ms, 300));
      } else reset(true, v, Math.max(1, dy));
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      clearTimeout(settleTimer);
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
      reset(false);
    };
  }, [disabled, threshold]);
  return ref;
}
