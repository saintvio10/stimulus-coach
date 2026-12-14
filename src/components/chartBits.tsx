import { fmtNum } from '../lib/utils';

/** Gemeinsame Diagramm-Bausteine (ohne recharts – damit sie die Startdatei nicht mit der Diagramm-Bibliothek belasten) */
export const axisProps = {
  tick: { fill: 'rgb(var(--muted))', fontSize: 11 },
  tickLine: false,
  axisLine: false,
} as const;

export function ChartTooltip({ active, payload, label, unit = '' }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; unit?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-line/10 bg-raised px-3 py-2 text-[calc(12px*var(--dt))] shadow-xl">
      <div className="mb-1 text-muted">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="tnum flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          {p.name}: <span className="font-semibold">{fmtNum(p.value, 1)}{unit}</span>
        </div>
      ))}
    </div>
  );
}
