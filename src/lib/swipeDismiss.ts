import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

/**
 * „Nach unten wischen zum Schließen“ (wie bei iOS-Sheets).
 * Greift nur bei einer klar senkrechten Bewegung nach unten und nur, wenn der scrollbare Inhalt ganz oben steht –
 * normales Scrollen, waagerechtes Wischen und Eingabefelder bleiben unberührt.
 * Weit genug (oder schnell genug) gezogen → das Fenster gleitet nach unten weg und schließt; sonst federt es zurück.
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

  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    let sx = 0,
      sy = 0,
      lastY = 0,
      lastT = 0,
      vel = 0,
      cur = 0;
    let tracking = false;
    let dragging = false;
    const timers: ReturnType<typeof setTimeout>[] = [];

    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"], [data-noswipe], [role="slider"]')) return;
      sx = e.touches[0].clientX;
      sy = lastY = e.touches[0].clientY;
      lastT = performance.now();
      vel = 0;
      cur = 0;
      tracking = true;
      dragging = false;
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
      const now = performance.now();
      const yy = e.touches[0].clientY;
      if (now > lastT) vel = (yy - lastY) / (now - lastT);
      lastY = yy;
      lastT = now;
      cur = y >= 0 ? y : -Math.min(28, Math.sqrt(-y) * 2.2);
      setDy(cur);
    };
    const end = () => {
      if (!tracking) return;
      tracking = false;
      if (!dragging) return;
      dragging = false;
      if (cur > distance || (vel > 0.5 && cur > 30)) {
        setPhase('out');
        timers.push(setTimeout(() => onCloseRef.current(), 220));
      } else {
        setPhase('back');
        setDy(0);
        timers.push(setTimeout(() => setPhase('idle'), 260));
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
      timers.forEach(clearTimeout);
    };
  }, [enabled, scrollRef, distance, selfScroll]);

  const style: CSSProperties =
    phase === 'idle'
      ? {}
      : {
          transform: phase === 'out' ? 'translateY(110%)' : `translateY(${dy}px)`,
          // je weiter nach unten gezogen, desto durchsichtiger (bis ~35 % kurz vor dem Schließen)
          opacity: phase === 'out' ? 0 : Math.max(0.35, 1 - dy / 450),
          transition: phase === 'drag' ? 'none' : 'transform .24s cubic-bezier(.2,.8,.2,1), opacity .24s ease-out',
          willChange: 'transform, opacity',
        };
  /** Abdunklung dahinter blendet beim Ziehen aus */
  const backdropOpacity = phase === 'out' ? 0 : phase === 'drag' || phase === 'back' ? Math.max(0, 1 - dy / 500) : 1;
  return { ref, style, backdropOpacity, dragging: phase === 'drag' };
}
