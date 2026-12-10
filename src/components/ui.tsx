import { forwardRef, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSwipeDismiss } from '../lib/swipeDismiss';
import { X } from 'lucide-react';
import { cn } from '../lib/utils';
import { useAppeared } from '../lib/motion';
import type { RecoveryColor } from '../lib/muscles';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type Size = 'sm' | 'md' | 'lg' | 'icon';

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }>(
  ({ className, variant = 'secondary', size = 'md', ...p }, ref) => (
    <button
      ref={ref}
      className={cn(
        'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40',
        variant === 'primary' && 'bg-fg text-bg hover:bg-fg/90',
        variant === 'secondary' && 'bg-raised text-fg hover:bg-[rgb(26_26_30)]',
        variant === 'ghost' && 'text-muted hover:bg-raised hover:text-fg',
        variant === 'outline' && 'border border-line/10 text-fg hover:bg-raised',
        variant === 'danger' && 'bg-rec-red/15 text-rec-red hover:bg-rec-red/25',
        size === 'sm' && 'h-8 px-3 text-[calc(13px*var(--dt))]',
        size === 'md' && 'h-10 px-4 text-[calc(14px*var(--dt))]',
        size === 'lg' && 'h-12 px-6 text-[calc(15px*var(--dt))]',
        size === 'icon' && 'h-9 w-9',
        className,
      )}
      {...p}
    />
  ),
);
Button.displayName = 'Button';

export function Card({ className, children, ...p }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('card min-w-0 p-4 sm:p-5', className)} {...p}>
      {children}
    </div>
  );
}

export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-3 flex items-center justify-between gap-3', className)}>
      <h2 className="text-[calc(15px*var(--dt))] font-semibold">{children}</h2>
      {action}
    </div>
  );
}

export function Badge({ children, tone = 'default', className }: { children: ReactNode; tone?: 'default' | 'accent' | RecoveryColor; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium',
        tone === 'default' && 'bg-raised text-muted',
        tone === 'accent' && 'bg-accent/15 text-accent',
        tone === 'green' && 'bg-rec-green/15 text-rec-green',
        tone === 'yellow' && 'bg-rec-yellow/15 text-rec-yellow',
        tone === 'orange' && 'bg-rec-orange/15 text-rec-orange',
        tone === 'red' && 'bg-rec-red/15 text-rec-red',
        tone === 'gray' && 'bg-raised text-muted',
        className,
      )}
    >
      {children}
    </span>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input
    ref={ref}
    className={cn(
      'h-11 w-full rounded-xl border border-line/10 bg-bg px-3 text-[calc(15px*var(--dt))] text-fg placeholder:text-muted focus:border-accent/60 focus:outline-none',
      className,
    )}
    {...p}
  />
));
Input.displayName = 'Input';

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="text-[calc(12px*var(--dt))] font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="text-[calc(12px*var(--dt))] text-muted">{hint}</span>}
    </label>
  );
}

export function Select({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn('h-11 w-full rounded-xl border border-line/10 bg-bg px-3 text-[calc(15px*var(--dt))] text-fg focus:border-accent/60 focus:outline-none', className)}
      {...p}
    />
  );
}

export function Switch({ checked, onChange, label, id }: { checked: boolean; onChange: (v: boolean) => void; label?: string; id?: string }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      // iOS-Schalter: 51 × 31 pt (toggles.md), grüne Fläche im eingeschalteten Zustand wie im System
      className={cn('relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200', checked ? 'bg-rec-green' : 'bg-fg/[0.16]')}
    >
      <span className={cn('absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_1px_1px_rgba(0,0,0,0.16)] transition-all duration-200', checked ? 'left-[22px]' : 'left-[2px]')} />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  className?: string;
}) {
  // mit dem Finger über die Leiste wischen wählt die Option unter dem Finger (wenn alles sichtbar ist, sonst normales Scrollen)
  const slide = useRef<{ id: number; x: number; on: boolean } | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(true);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const check = () => setFits(el.scrollWidth <= el.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [options.length]);
  const pickAt = (x: number, y: number) => {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('[data-seg]') as HTMLElement | null;
    const v = el?.dataset.seg as T | undefined;
    if (v != null && v !== value && options.some((o) => o.value === v)) {
      try {
        navigator.vibrate?.(4);
      } catch {
        /* ignore */
      }
      onChange(v);
    }
  };
  return (
    <div
      ref={bar}
      className={cn('scroll-x inline-flex max-w-full rounded-full bg-raised p-1', className)}
      onPointerDown={(e) => {
        if (!fits) return;
        slide.current = { id: e.pointerId, x: e.clientX, on: false };
      }}
      onPointerMove={(e) => {
        const st = slide.current;
        if (!st || st.id !== e.pointerId) return;
        if (!st.on) {
          if (Math.abs(e.clientX - st.x) < 12) return;
          st.on = true;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
        }
        pickAt(e.clientX, e.clientY);
      }}
      onPointerUp={() => (slide.current = null)}
      onPointerCancel={() => (slide.current = null)}
      style={fits ? { touchAction: 'pan-y' } : undefined}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          data-seg={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            // 36 pt hoch + 4 pt Rand im Container = 44 pt Tippfläche
            'h-9 min-w-[44px] shrink-0 rounded-full px-3 text-[calc(13px*var(--dt))] font-medium transition',
            value === o.value ? 'bg-fg text-bg' : 'text-muted hover:text-fg',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({ active, children, onClick, className }: { active?: boolean; children: ReactNode; onClick?: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[calc(13px*var(--dt))] font-medium transition active:scale-[0.97]',
        active ? 'border-accent/50 bg-accent/15 text-fg' : 'border-line/10 text-muted hover:border-line/20 hover:text-fg',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  top,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** über Vollbild-Ansichten (z. B. Trainingsauswertung) anzeigen */
  top?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', k);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(<SheetBody onClose={onClose} title={title} footer={footer} wide={wide} top={top}>{children}</SheetBody>, document.body);
}

/** Inhalt des Sheets – eigene Komponente, damit „nach unten wischen“ erst mit dem geöffneten Fenster startet */
function SheetBody({ onClose, title, children, footer, wide, top }: { onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean; top?: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const swipe = useSwipeDismiss(onClose, { scrollRef });
  return (
    <div className={cn('fixed inset-0 flex items-end justify-center sm:items-center', top ? 'z-[75]' : 'z-50')} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
      <div className="absolute inset-0 animate-scrim-in bg-black/70 backdrop-blur-sm" style={{ opacity: swipe.backdropOpacity, transition: swipe.dragging ? 'none' : `opacity ${swipe.curve?.ms ?? 240}ms ease-out` }} onClick={onClose} />
      <div ref={swipe.ref} style={swipe.style} className={cn('relative flex w-full justify-center', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <div className="relative flex max-h-[92vh] w-full animate-sheet-up flex-col rounded-t-[1.5rem] border border-line/10 bg-surface sm:animate-fade-up sm:rounded-[1.5rem]">
          {/* Griff: zeigt, dass man das Fenster nach unten wegwischen kann */}
          <div className="flex justify-center pt-2 sm:hidden" aria-hidden>
            <div className="h-[5px] w-9 rounded-full bg-line/25" />
          </div>
          <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-2 sm:pt-4">
            <div className="min-w-0 text-[calc(17px*var(--dt))] font-semibold">{title}</div>
            <Button size="icon" variant="ghost" onClick={onClose} aria-label="Schließen">
              <X size={18} />
            </Button>
          </div>
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
          {/* weicher Übergang statt harter Linie, wo Inhalt unter die Fußzeile läuft */}
          {footer && <div className="safe-b relative px-5 py-3 before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-5 before:bg-gradient-to-t before:from-surface before:to-transparent before:content-['']">{footer}</div>}
        </div>
      </div>
    </div>
  );
}

/**
 * +/−-Knopf: Antippen = ein Schritt; gedrückt halten = wiederholt, immer schneller (mit leichter Vibration).
 * Hält eigene Berührungen von umgebenden Wisch-Gesten (Zahlen-Wischen) fern.
 */
export function RepeatButton({
  onStep,
  className,
  children,
  disabled,
  label,
}: {
  onStep: () => void;
  className?: string;
  children: ReactNode;
  disabled?: boolean;
  label: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const st = useRef<{ t?: ReturnType<typeof setTimeout>; n: number; repeated: boolean }>({ n: 0, repeated: false });
  const stepRef = useRef(onStep);
  stepRef.current = onStep;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const stopProp = (e: TouchEvent) => e.stopPropagation();
    el.addEventListener('touchstart', stopProp, { passive: true });
    return () => {
      el.removeEventListener('touchstart', stopProp);
      clearTimeout(st.current.t);
    };
  }, []);
  const stop = () => clearTimeout(st.current.t);
  const tick = () => {
    const s = st.current;
    s.repeated = true;
    s.n++;
    stepRef.current();
    try {
      navigator.vibrate?.(4);
    } catch {
      /* ignore */
    }
    s.t = setTimeout(tick, Math.max(60, 240 - s.n * 22));
  };
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      aria-label={label}
      className={cn('select-none [-webkit-touch-callout:none]', className)}
      onPointerDown={() => {
        st.current.repeated = false;
        st.current.n = 0;
        stop();
        st.current.t = setTimeout(tick, 420);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (st.current.repeated) {
          st.current.repeated = false;
          return;
        }
        stepRef.current();
      }}
    >
      {children}
    </button>
  );
}

/** Beliebiges Panel per Wisch nach unten schließen (gleiches Verhalten wie bei Sheets) */
export function SwipeDown({ onClose, children, className }: { onClose: () => void; children: ReactNode; className?: string }) {
  const sw = useSwipeDismiss(onClose, { selfScroll: true });
  return (
    <div ref={sw.ref} style={sw.style} className={className}>
      {children}
    </div>
  );
}

/** Kreisförmige Fortschrittsanzeige */
export function Ring({
  value,
  size = 72,
  stroke = 7,
  color = 'rgb(var(--accent))',
  children,
}: {
  value: number; // 0–1
  size?: number;
  stroke?: number;
  color?: string;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  // startet leer und füllt sich beim Erscheinen
  const v = useAppeared() ? Math.max(0, Math.min(1, value)) : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--raised))" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          style={{ transition: 'stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
}

export function Bar({ value, color = 'rgb(var(--accent))', className, marker }: { value: number; color?: string; className?: string; marker?: number }) {
  const on = useAppeared();
  return (
    <div className={cn('relative h-1.5 w-full overflow-hidden rounded-full bg-raised', className)}>
      <div className="h-full rounded-full transition-all duration-700 ease-out" style={{ width: `${on ? Math.max(0, Math.min(1, value)) * 100 : 0}%`, background: color }} />
      {marker != null && <div className="absolute top-0 h-full w-px bg-fg/50" style={{ left: `${Math.min(1, marker) * 100}%` }} />}
    </div>
  );
}

export function Stat({ label, value, sub, className }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="label">{label}</div>
      <div className="tnum mt-1 text-[calc(22px*var(--dt))] font-semibold leading-none tracking-tight">{value}</div>
      {sub && <div className="mt-1 truncate text-[calc(12px*var(--dt))] text-muted">{sub}</div>}
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 py-8 text-center">
      {icon && <div className="text-muted">{icon}</div>}
      <div className="font-medium">{title}</div>
      {text && <p className="max-w-sm text-[calc(13px*var(--dt))] text-muted">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    // iOS „Large Title“: 34 pt fett (typography.md › Specifications); Untertitel darunter als Subhead statt Versal-Zeile darüber
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3 pt-2">
      <div className="min-w-0">
        <h1 className="text-[calc(34px*var(--dt))] font-bold leading-[1.1] tracking-[-0.02em]">{title}</h1>
        {sub && <div className="mt-0.5 text-[calc(15px*var(--dt))] text-muted">{sub}</div>}
      </div>
      {action}
    </header>
  );
}

export function Confirm({
  open,
  onClose,
  onConfirm,
  title,
  text,
  confirmLabel = 'Bestätigen',
  danger,
  top,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  text?: string;
  confirmLabel?: string;
  danger?: boolean;
  top?: boolean;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      top={top}
      title={title}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      {text && <p className="text-[calc(14px*var(--dt))] text-muted">{text}</p>}
    </Sheet>
  );
}

export function Toast({ message, action, onAction }: { message: string | null; action?: { label: string } | null; onAction?: () => void }) {
  if (!message) return null;
  // mit Aktion (z. B. „Rückgängig“): unten in der Daumenzone, über der Navigation; sonst oben als kurze Info
  if (action)
    return createPortal(
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+84px)] z-[95] flex justify-center px-4 lg:bottom-6" data-testid="undo-toast">
        <div className="pointer-events-auto flex animate-toast-up items-center gap-3 rounded-full border border-line/10 bg-raised py-1.5 pl-4 pr-1.5 text-[calc(14px*var(--dt))] shadow-[0_12px_40px_rgba(0,0,0,0.55)]">
          <span className="min-w-0 truncate">{message}</span>
          <button onClick={onAction} className="shrink-0 rounded-full bg-fg px-3.5 py-1.5 text-[calc(13px*var(--dt))] font-semibold text-bg active:scale-95">
            {action.label}
          </button>
        </div>
      </div>,
      document.body,
    );
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top,0px)+12px)] z-[95] flex justify-center px-4">
      <div className="animate-materialize rounded-full border border-line/10 bg-raised px-4 py-2 text-[calc(14px*var(--dt))] shadow-xl">{message}</div>
    </div>,
    document.body,
  );
}

/** Breiter Fortschrittsbalken mit grünem Verlauf und Beschriftung im Balken */
export function GlowProgress({
  value,
  label,
  className,
  height = 44,
  onDark,
  children,
}: {
  value: number;
  label?: ReactNode;
  className?: string;
  height?: number;
  /** Auf dauerhaft dunklem Grund (Fokusmodus): Spur und Text unabhängig vom Theme */
  onDark?: boolean;
  children?: ReactNode;
}) {
  const v = useAppeared() ? Math.max(0, Math.min(1, value)) : 0;
  const fillW = `max(${height}px, ${v * 100}%)`;
  const labelBase = cn(
    // volle Balkenbreite, Text rechts – so beziehen sich die %-Werte des Clip-Pfads auf den ganzen Balken
    'tnum pointer-events-none absolute inset-0 flex items-center justify-end whitespace-nowrap pr-4 font-medium',
    height < 36 ? 'text-[calc(12.5px*var(--dt))]' : 'text-[calc(14.5px*var(--dt))]',
  );
  return (
    <div
      className={cn('relative w-full overflow-hidden rounded-full', onDark ? 'bg-fg/[0.12]' : 'bg-[rgb(var(--raised))]', className)}
      style={{ height }}
      data-testid="glow-progress"
    >
      <div
        className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out"
        style={{
          width: fillW,
          background: 'linear-gradient(90deg, #0b8f5a 0%, #22c47e 32%, #6ee7a8 64%, #ecfff4 100%)',
          boxShadow: '0 0 22px rgba(61, 220, 151, 0.35), inset 0 1px 0 rgba(255,255,255,0.35)',
        }}
      />
      {label != null && (
        <>
          {/* Zwei deckungsgleiche Textebenen: hell über dem leeren Teil, dunkel über der Füllung –
              die dunkle Ebene wird exakt an der Füllkante abgeschnitten (auch mitten in einer Zahl). */}
          <span className={cn(labelBase, 'text-fg')} data-layer="track">
            {label}
          </span>
          <span
            aria-hidden
            className={cn(labelBase, 'text-[#0d3b26] transition-[clip-path] duration-700 ease-out')}
            style={{ clipPath: `inset(0 calc(100% - ${fillW}) 0 0)`, WebkitClipPath: `inset(0 calc(100% - ${fillW}) 0 0)` }}
            data-layer="fill"
          >
            {label}
          </span>
        </>
      )}
      {children}
    </div>
  );
}
