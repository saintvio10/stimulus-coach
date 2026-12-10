import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { liveTranslate, project, rubberband, spring, springTransition, Velocity } from './spring';

/**
 * „Nach unten wischen zum Schließen“ (wie bei iOS-Sheets).
 * Greift nur bei einer klar senkrechten Bewegung nach unten und nur, wenn der scrollbare Inhalt ganz oben steht –
 * normales Scrollen, waagerechtes Wischen und Eingabefelder bleiben unberührt.
 *
 * Bewegung nach Apples „Fluid Interfaces“:
 * - folgt dem Finger 1:1, nach oben mit Gummiband
 * - beim Loslassen entscheidet die *projizierte* Endposition (Schwung), nicht die Loslass-Position
 * - die Feder übernimmt die Fingergeschwindigkeit (keine Naht); zurück mit leichtem Nachfedern nur nach Schwung
 * - jederzeit wieder greifbar: ein zurückfederndes Fenster wird an seiner aktuellen Position weitergezogen
 */
export function useSwipeDismiss(
  onClose: () => void,
  opts: { enabled?: boolean; scrollRef?: RefObject<HTMLElement | null>; distance?: number; /** das gezogene Element scrollt selbst */ selfScroll?: boolean } = {},
) {
  const { enabled = true, scrollRef, distance = 110, selfScroll = false } = opts;
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [dy, setDy] = useState(0);
  const [phase, setPhase] = useState<'idle' | 'drag' | 'back' | 'out'>('idle');
  const [curve, setCurve] = useState<{ easing: string; ms: number }>(() => spring({ response: 0.3 }));
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    let sx = 0,
      sy = 0,
      base = 0,
      cur = 0;
    let tracking = false;
    let dragging = false;
    const vel = new Velocity();
    const timers: ReturnType<typeof setTimeout>[] = [];
    const clearTimers = () => timers.splice(0).forEach(clearTimeout);

    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (phaseRef.current === 'out') return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"], [data-noswipe], [role="slider"]')) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      cur = 0;
      base = 0;
      tracking = true;
      dragging = false;
      // mitten im Zurückfedern gegriffen → an der sichtbaren Position weitermachen, ohne Sprung
      if (phaseRef.current === 'back') {
        clearTimers();
        base = liveTranslate(el).y;
        cur = base;
        dragging = true;
        setDy(base);
        setPhase('drag');
      }
      vel.reset(sy);
    };
    const move = (e: TouchEvent) => {
      if (!tracking) return;
      const x = e.touches[0].clientX - sx;
      const y = e.touches[0].clientY - sy;
      if (!dragging) {
        if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
        const sc = scrollRef?.current ?? (selfScroll ? el : null);
        const inScroller = !!sc && sc.contains(e.target as Node);
        const atTop = !inScroller || sc!.scrollTop <= 0;
        // nach oben: nur „Nachgeben“ (Gummiband), wenn der Inhalt selbst nicht scrollt
        const canScroll = !!sc && sc.scrollHeight > sc.clientHeight + 1;
        if (y < 0 && Math.abs(y) > Math.abs(x) * 1.2 && !canScroll) {
          dragging = true;
          setPhase('drag');
        } else if (y > 0 && Math.abs(y) > Math.abs(x) * 1.2 && atTop) {
          dragging = true;
          setPhase('drag');
        } else {
          tracking = false;
          return;
        }
      }
      e.preventDefault();
      vel.push(e.touches[0].clientY);
      const raw = base + y;
      cur = raw >= 0 ? raw : rubberband(raw, el.offsetHeight || 600);
      setDy(cur);
    };
    const end = () => {
      if (!tracking) return;
      tracking = false;
      if (!dragging) return;
      dragging = false;
      const v = vel.get();
      const h = el.offsetHeight || 600;
      // Zielwahl über die projizierte Endposition: offen (0) oder geschlossen (unten)
      const projected = cur + project(v);
      const close = cur > distance || (cur > 24 && v > 0 && projected > Math.min(h * 0.5, distance * 2.2));
      if (close) {
        const remaining = h * 1.1 - cur;
        const s = spring({ damping: 1, response: 0.3, velocity: Math.max(0, v), distance: remaining });
        setCurve(s);
        setPhase('out');
        // schließen, sobald das Fenster optisch draußen ist
        timers.push(setTimeout(() => onCloseRef.current(), Math.min(s.ms, 320)));
      } else {
        // zurück zur Ruhelage; mit Schwung nach oben leicht nachfedern (Sheet-Werte: Dämpfung 0,8 · 0,3 s)
        const s = spring({ damping: Math.abs(v) > 300 ? 0.8 : 1, response: 0.3, velocity: -v, distance: cur });
        setCurve(s);
        setPhase('back');
        setDy(0);
        timers.push(setTimeout(() => setPhase('idle'), s.ms + 20));
      }
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
      clearTimers();
    };
  }, [enabled, scrollRef, distance, selfScroll]);

  const style: CSSProperties =
    phase === 'idle'
      ? {}
      : {
          transform: phase === 'out' ? 'translateY(110%)' : `translateY(${dy}px)`,
          // je weiter nach unten gezogen, desto durchsichtiger (bis ~35 % kurz vor dem Schließen)
          opacity: phase === 'out' ? 0.35 : Math.max(0.35, 1 - Math.max(0, dy) / 450),
          transition: phase === 'drag' ? 'none' : springTransition(['transform', 'opacity'], curve),
          willChange: 'transform, opacity',
        };
  /** Abdunklung dahinter blendet beim Ziehen aus */
  const backdropOpacity = phase === 'out' ? 0 : phase === 'drag' || phase === 'back' ? Math.max(0, 1 - Math.max(0, dy) / 500) : 1;
  return { ref, style, backdropOpacity, dragging: phase === 'drag', curve: phase === 'drag' ? null : curve };
}
