import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fadeArea, fadeDef } from './ChartFade';
import { ChartTooltip, axisProps } from './chartBits';
import { fmtNum } from '../lib/utils';

/** Gewichtsverlauf: Tageswerte + 7-Tage-Schnitt (eigene Datei, damit recharts erst bei Bedarf geladen wird) */
export default function WeightChart({ series, height = 200 }: { series: { label: string; weight: number; avg: number }[]; height?: number }) {
  if (series.length < 2) return <p className="py-6 text-center text-[calc(13px*var(--dt))] text-muted">Ab zwei Einträgen erscheint hier deine Verlaufskurve.</p>;
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={series} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
          <defs>{fadeDef('f-weight', 'rgb(var(--rec-green))')}</defs>
          <CartesianGrid vertical={false} stroke="rgb(var(--line) / 0.06)" />
          <XAxis dataKey="label" {...axisProps} minTickGap={24} />
          <YAxis {...axisProps} domain={['dataMin - 0.5', 'dataMax + 0.5']} tickFormatter={(v) => fmtNum(v, 1)} />
          <Tooltip content={<ChartTooltip unit=" kg" />} />
          <Area type="monotone" dataKey="avg" fill="url(#f-weight)" baseValue="dataMin" {...fadeArea} />
          <Line type="monotone" dataKey="weight" name="Gewicht" stroke="rgb(var(--rec-green) / 0.45)" strokeWidth={1.5} isAnimationActive={false} dot={{ r: 2.5, fill: 'rgb(var(--rec-green) / 0.6)', strokeWidth: 0 }} />
          <Line type="monotone" dataKey="avg" name="Ø 7 Tage" stroke="rgb(var(--rec-green))" strokeWidth={2.5} isAnimationActive={false} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
