import { useRef, useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { liveTranslate, project, rubberband, spring, springTransition, Velocity } from '../lib/spring';

const ACTION_W = 92;

/**
 * Apple-artiges „Wischen zum Löschen“: nach links wischen zeigt eine rote Aktion,
 * ganz durchwischen löst sie direkt aus. Vertikales Scrollen bleibt unberührt.
 */
export function SwipeRow({
  children,
  onAction,
  label = 'Entfernen',
  disabled,
  className,
}: {
  children: ReactNode;
  onAction: () => void;
  label?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [dx, setDx] = useState(0);
  const [anim, setAnim] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [curve, setCurve] = useState(() => spring({ response: 0.3 }));
  const inner = useRef<HTMLDivElement>(null);
  const vel = useRef(new Velocity());
  /** zu einem Ziel federn, Fingergeschwindigkeit wird übernommen; Nachfedern nur nach Schwung */
  const settle = (to: number, v = 0, from = dx) => {
    setCurve(spring({ damping: Math.abs(v) > 300 ? 0.82 : 1, response: 0.3, velocity: to < from ? -v : v, distance: Math.max(1, Math.abs(to - from)) }));
    setAnim(true);
    setDx(to);
  };
  const st = useRef<{ x: number; y: number; base: number; lock: 'h' | 'v' | null; id: number; moved: boolean } | null>(null);
  const width = useRef(360);
  const root = useRef<HTMLDivElement>(null);
  const justSwiped = useRef(false);

  const fire = (v = 0) => {
    setCurve(spring({ damping: 1, response: 0.28, velocity: Math.max(0, -v), distance: Math.max(1, width.current + dx) }));
    setAnim(true);
    setLeaving(true);
    setDx(-width.current);
    try {
      navigator.vibrate?.(12);
    } catch {
      /* ignore */
    }
    setTimeout(() => {
      onAction();
      setLeaving(false);
      setDx(0);
    }, 220);
  };

  return (
    <div
      ref={root}
      data-noswipe
      className={cn('relative', className)}
      style={{ touchAction: 'pan-y' }}
      onPointerDown={(e) => {
        if (disabled || leaving) return;
        const t = e.target as HTMLElement;
        if (t.closest('input,textarea,select,[data-noswiperow]')) return;
        width.current = root.current?.offsetWidth ?? 360;
        // aktuelle, sichtbare Position als Ausgangspunkt (auch mitten in einer Animation)
        const live = inner.current ? liveTranslate(inner.current).x : dx;
        if (live !== dx) {
          setAnim(false);
          setDx(live);
        }
        st.current = { x: e.clientX, y: e.clientY, base: live, lock: null, id: e.pointerId, moved: false };
        vel.current.reset(e.clientX);
      }}
      onPointerMove={(e) => {
        const s = st.current;
        if (!s || s.id !== e.pointerId) return;
        const mx = e.clientX - s.x;
        const my = e.clientY - s.y;
        if (!s.lock) {
          if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
          s.lock = Math.abs(mx) > Math.abs(my) ? 'h' : 'v';
          if (s.lock === 'h') {
            setAnim(false);
            try {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            } catch {
              /* ignore */
            }
          }
        }
        if (s.lock !== 'h') return;
        s.moved = true;
        vel.current.push(e.clientX);
        let v = s.base + mx;
        if (v > 0) v = rubberband(v, width.current); // Gummiband nach rechts: Widerstand wächst mit der Strecke
        setDx(Math.max(-width.current, v));
      }}
      onPointerUp={() => {
        const s = st.current;
        st.current = null;
        if (!s || s.lock !== 'h') return;
        const v = vel.current.get();
        // Ziel aus der projizierten Endposition: zu · Aktion offen · ganz durch (= auslösen)
        const projected = dx + project(v);
        if (dx < -width.current * 0.55 || (dx < -ACTION_W && v < 0 && projected < -width.current * 0.9)) fire(v);
        else settle(Math.abs(projected + ACTION_W) < Math.abs(projected) ? -ACTION_W : 0, v);
        // den Klick, der direkt auf das Wischen folgt, unterdrücken
        if (s.moved) {
          justSwiped.current = true;
          setTimeout(() => (justSwiped.current = false), 80);
        }
      }}
      onPointerCancel={() => {
        st.current = null;
        settle(dx < -ACTION_W / 2 ? -ACTION_W : 0);
      }}
      onClickCapture={(e) => {
        if (justSwiped.current) {
          justSwiped.current = false;
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        // offene Aktion: Tippen auf die Karte schließt sie wieder
        if (dx !== 0 && !leaving && !(e.target as HTMLElement).closest('[data-swipe-action]')) {
          e.stopPropagation();
          e.preventDefault();
          settle(0);
        }
      }}
    >
      {dx < 0 && (
        <div className="absolute inset-0 flex items-stretch justify-end overflow-hidden rounded-[1.25rem] bg-rec-red">
          <button
            data-swipe-action
            onClick={() => fire()}
            aria-label={label}
            className="flex flex-col items-center justify-center gap-1 text-[calc(12px*var(--dt))] font-semibold text-white"
            style={{ width: Math.max(ACTION_W, -dx) }}
          >
            <Trash2 size={20} />
            {label}
          </button>
        </div>
      )}
      <div ref={inner} className="relative" style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: anim ? springTransition(['transform'], curve) : undefined }}>
        {children}
      </div>
    </div>
  );
}
