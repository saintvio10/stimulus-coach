import { useEffect, useId, useRef, useState } from 'react';
import { cn, fmtNum } from '../lib/utils';
import { haptic } from '../lib/gestures';

export interface ScrubPoint {
  /** Beschriftung (z. B. „Mi 4.11.“) */
  label: string;
  value: number;
  /** Zusatz, z. B. „80 kg × 10“ */
  detail?: string;
  /** Rekord an diesem Punkt */
  pr?: boolean;
}

/**
 * Verlaufskurve zum Anfassen: Finger (oder Maus) über das Diagramm ziehen zeigt für den nächstgelegenen Punkt Datum,
 * Wert, Satz und ob es ein Rekord war. Ohne Berührung ist der letzte Punkt ausgewählt. Waagerechtes Ziehen
 * blockiert das senkrechte Scrollen nicht.
 */
export function ScrubChart({
  points,
  unit = '',
  digits = 1,
  height = 92,
  tone = 'accent',
  dark,
  className,
  valueLabel = 'e1RM',
}: {
  points: ScrubPoint[];
  unit?: string;
  digits?: number;
  height?: number;
  tone?: 'accent' | 'green' | 'red' | 'muted';
  dark?: boolean;
  className?: string;
  valueLabel?: string;
}) {
  const gid = `sc-${useId().replace(/:/g, '')}`;
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(300);
  const [sel, setSel] = useState<number | null>(null);
  const touching = useRef(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 300));
    ro.observe(el);
    setW(el.clientWidth || 300);
    return () => ro.disconnect();
  }, []);
  if (points.length < 2) return null;
  const P = 8;
  const H = height;
  const lo = Math.min(...points.map((p) => p.value));
  const hi = Math.max(...points.map((p) => p.value));
  const span = hi - lo || 1;
  const xs = points.map((_, i) => P + (i * (w - 2 * P)) / (points.length - 1));
  const ys = points.map((p) => H - P - ((p.value - lo) / span) * (H - 2 * P - 6));
  const col = tone === 'green' ? 'rgb(var(--rec-green))' : tone === 'red' ? 'rgb(var(--rec-red))' : tone === 'muted' ? 'rgb(var(--line) / 0.6)' : 'rgb(var(--accent))';
  const idx = sel ?? points.length - 1;
  const cur = points[idx];
  const prev = idx > 0 ? points[idx - 1] : null;
  const diff = prev ? ((cur.value - prev.value) / (prev.value || 1)) * 100 : null;
  const pick = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const x = clientX - r.left;
    let best = 0;
    for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i;
    setSel((old) => {
      if (old !== best) haptic(3);
      return best;
    });
  };
  const muted = dark ? 'text-fg/65' : 'text-muted';
  return (
    <div className={cn('select-none', className)}>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-[calc(12px*var(--dt))]" data-testid="scrub-readout">
        <span className={cn('min-w-0 truncate', muted)}>
          <span className={cn('font-semibold', dark ? 'text-fg' : 'text-fg')}>{cur.label}</span>
          {cur.detail ? ` · ${cur.detail}` : ''}
          {cur.pr && <span className="gold-text ml-1 font-semibold">🏆 Rekord</span>}
        </span>
        <span className="tnum shrink-0">
          <span className={cn('font-semibold', dark ? 'text-fg' : 'text-fg')}>
            {valueLabel} {fmtNum(cur.value, digits)}
            {unit}
          </span>
          {diff != null && Math.abs(diff) >= 0.05 && <span className={cn('ml-1', diff > 0 ? 'text-rec-green' : 'text-rec-red')}>{`${diff > 0 ? '+' : ''}${fmtNum(diff, 1)} %`}</span>}
        </span>
      </div>
      <div
        ref={box}
        className="relative w-full cursor-crosshair"
        style={{ height: H, touchAction: 'pan-y' }}
        role="img"
        aria-label={`Verlauf: ${points.map((p) => `${p.label} ${fmtNum(p.value, digits)}${unit}`).join(', ')}`}
        data-testid="scrub-chart"
        onPointerDown={(e) => {
          touching.current = true;
          pick(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || touching.current) pick(e.clientX);
        }}
        onPointerUp={() => (touching.current = false)}
        onPointerCancel={() => (touching.current = false)}
        onPointerLeave={(e) => {
          touching.current = false;
          if (e.pointerType === 'mouse') setSel(null);
        }}
      >
        <svg width={w} height={H} className="absolute inset-0 overflow-visible" aria-hidden>
          <defs>
            <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={col} stopOpacity={0.28} />
              <stop offset="100%" stopColor={col} stopOpacity={0} />
            </linearGradient>
          </defs>
          <polygon points={`${xs[0]},${H} ${xs.map((x, i) => `${x},${ys[i]}`).join(' ')} ${xs[xs.length - 1]},${H}`} fill={`url(#${gid})`} />
          <polyline points={xs.map((x, i) => `${x},${ys[i]}`).join(' ')} fill="none" stroke={col} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {points.map((p, i) =>
            p.pr ? <circle key={i} cx={xs[i]} cy={ys[i]} r={3.2} fill="rgb(var(--gold))" /> : <circle key={i} cx={xs[i]} cy={ys[i]} r={1.8} fill={col} opacity={0.6} />,
          )}
          <line x1={xs[idx]} x2={xs[idx]} y1={2} y2={H} stroke={dark ? 'rgb(var(--fg)/0.35)' : 'rgb(var(--line) / 0.3)'} strokeDasharray="3 3" />
          <circle cx={xs[idx]} cy={ys[idx]} r={5.5} fill={col} stroke={dark ? '#111' : 'rgb(var(--bg))'} strokeWidth={2} />
        </svg>
      </div>
      <div className={cn('mt-0.5 flex justify-between text-[calc(11px*var(--dt))]', muted)}>
        <span>{points[0].label}</span>
        <span>← Finger über die Kurve ziehen →</span>
        <span>{points[points.length - 1].label}</span>
      </div>
    </div>
  );
}
