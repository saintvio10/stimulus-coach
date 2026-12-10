import { useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../lib/utils';
import { gestureLock, haptic } from '../lib/gestures';
import { liveTranslate, project, spring, springTransition, Velocity } from '../lib/spring';

/**
 * Satz per Wischen nach rechts abhaken: Unter der Zeile erscheint ein grüner Haken, ab ~40 % Breite (oder schnellem
 * Wisch) wird ausgelöst. Senkrechtes Scrollen und Zahlen-Wischen bleiben unberührt; der Wisch löscht nicht die Übung.
 */
export function SwipeComplete({
  children,
  onComplete,
  disabled,
  className,
  label = 'Erledigt',
  icon,
  innerClassName,
}: {
  children: ReactNode;
  onComplete: () => void;
  disabled?: boolean;
  className?: string;
  /** Text unter der Zeile beim Wischen (Standard „Erledigt“) */
  label?: string;
  icon?: ReactNode;
  /** Hintergrund der Zeile selbst, damit die Aktion darunter erst beim Wischen sichtbar wird */
  innerClassName?: string;
}) {
  const [dx, setDx] = useState(0);
  const [anim, setAnim] = useState(true);
  const [curve, setCurve] = useState(() => spring({ response: 0.3 }));
  const root = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const vel = useRef(new Velocity());
  const st = useRef<{ x: number; y: number; t: number; lock: 'h' | 'v' | null; id: number; armed: boolean } | null>(null);
  const justSwiped = useRef(false);
  const width = () => root.current?.offsetWidth ?? 340;
  const reset = (v = 0) => {
    // zurück mit Feder, Fingergeschwindigkeit wird übernommen; Nachfedern nur nach Schwung
    setCurve(spring({ damping: Math.abs(v) > 300 ? 0.8 : 1, response: 0.3, velocity: -v, distance: Math.max(1, dx) }));
    setAnim(true);
    setDx(0);
  };
  return (
    <div
      ref={root}
      data-noswiperow
      data-swipe-complete
      className={cn('relative', className)}
      style={{ touchAction: 'pan-y' }}
      onPointerDown={(e) => {
        if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
        // mitten im Zurückgleiten gegriffen → an der sichtbaren Position weiterziehen
        const base = Math.max(0, liveTranslate(inner.current).x);
        st.current = { x: e.clientX - base, y: e.clientY, t: performance.now(), lock: null, id: e.pointerId, armed: false };
        vel.current.reset(e.clientX);
        if (base > 0) {
          setAnim(false);
          setDx(base);
        }
      }}
      onPointerMove={(e) => {
        const s = st.current;
        if (!s || s.id !== e.pointerId) return;
        if (gestureLock.scrub) {
          st.current = null;
          return reset();
        }
        const mx = e.clientX - s.x;
        const my = e.clientY - s.y;
        if (!s.lock) {
          if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
          s.lock = mx > 0 && Math.abs(mx) > Math.abs(my) * 1.3 ? 'h' : 'v';
          if (s.lock === 'h') {
            setAnim(false);
            try {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            } catch {
              /* ignore */
            }
            // offenes Eingabefeld schließen, damit die Tastatur nicht stört
            (document.activeElement as HTMLElement | null)?.blur?.();
          }
        }
        if (s.lock !== 'h') return;
        vel.current.push(e.clientX);
        const v = Math.max(0, mx);
        const armed = v > width() * 0.4;
        if (armed !== s.armed) {
          s.armed = armed;
          if (armed) haptic(6);
        }
        setDx(v);
      }}
      onPointerUp={(e) => {
        const s = st.current;
        st.current = null;
        if (!s || s.lock !== 'h') return;
        const v = vel.current.get();
        // Ziel über die projizierte Endposition wählen (Schwung zählt mit)
        const fast = dx > 40 && v > 0 && dx + project(v) > width() * 0.5;
        justSwiped.current = true;
        setTimeout(() => (justSwiped.current = false), 80);
        if (s.armed || fast) {
          if (!s.armed) haptic(6);
          const sp = spring({ damping: 1, response: 0.28, velocity: Math.max(0, v), distance: Math.max(1, width() - dx) });
          setCurve(sp);
          setAnim(true);
          setDx(width());
          setTimeout(() => {
            onComplete();
            setAnim(false);
            setDx(0);
            requestAnimationFrame(() => setAnim(true));
          }, Math.min(sp.ms, 200));
        } else reset(v);
      }}
      onPointerCancel={() => {
        st.current = null;
        reset();
      }}
      onClickCapture={(e) => {
        if (justSwiped.current) {
          justSwiped.current = false;
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      {dx > 0 && (
        <div
          className={cn(
            'absolute inset-0 flex items-center gap-2 overflow-hidden rounded-2xl pl-4 text-[calc(13px*var(--dt))] font-semibold transition-colors',
            dx > width() * 0.4 ? 'bg-rec-green text-black' : 'bg-rec-green/25 text-rec-green',
          )}
          aria-hidden
        >
          <span className="grid place-items-center" style={{ transform: `scale(${Math.min(1.25, 0.7 + dx / 300)})` }}>
            {icon ?? <Check size={20} strokeWidth={3} />}
          </span>
          {label}
        </div>
      )}
      <div ref={inner} className={cn('relative', innerClassName)} style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: anim ? springTransition(['transform'], curve) : undefined }}>
        {children}
      </div>
    </div>
  );
}
