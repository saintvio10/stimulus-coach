import { confirmedRir } from '../engine/style';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BarChart3, Check, Clock, Dumbbell, Flame, Hourglass, Layers, Minus, Repeat2, TrendingDown, TrendingUp, Trophy, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { useSwipeDismiss } from '../lib/swipeDismiss';
import { usePlan, useRouter, useToast } from '../lib/hooks';
import type { AppData, MuscleId, Session, SetLog } from '../lib/types';
import { personalTarget } from '../engine/planner';
import { MUSCLE } from '../lib/muscles';
import { ScrubChart } from './ScrubChart';
import { cn, fmtDate, fmtMin, fmtNum, fmtShortDay, relDayLabel } from '../lib/utils';
import { bodyWeightAt, estimateKcal, exerciseComparison, sessionStats, sessionsThisWeek, fmtMinSec, KCAL_MET, type ExerciseCompare } from '../engine/sessionStats';
import { streakInfo } from '../engine/stats';
import { weeklyQuests } from '../engine/quests';
import { RPE_SCALE, rpeLabel, sessionLoad } from '../engine/srpe';
import { FigureFrame, MuscleFigure } from './MuscleFigure';
import { withUndo } from '../lib/undo';
import { CardioQuick } from './CardioQuick';
import { BackupButton } from './Backup';

/** Zahl hochzählen lassen (kurz, ~0,9 s) */
function useCountUp(target: number, ms = 900, delay = 0) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now() + delay;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - t0) / ms));
      setV(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms, delay]);
  return v;
}

function Count({ value, digits = 0, delay = 0 }: { value: number; digits?: number; delay?: number }) {
  const v = useCountUp(value, 900, delay);
  return <>{fmtNum(v, digits)}</>;
}

function Tile({ icon, label, children, sub, delay, good }: { icon: ReactNode; label: string; children: ReactNode; sub?: ReactNode; delay: number; /** Wert ist wirklich gut → leicht grün */ good?: boolean }) {
  return (
    <div className="animate-fade-up rounded-2xl bg-fg/[0.05] p-3.5 ring-1 ring-line/[0.06]" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-center gap-1.5 text-[calc(11px*var(--dt))] font-semibold uppercase tracking-wider text-fg/60">
        {icon}
        {label}
      </div>
      <div className={cn('tnum mt-1.5 text-[calc(24px*var(--dt))] font-semibold leading-none tracking-tight', good ? 'text-rec-green' : 'text-fg')}>{children}</div>
      {sub && <div className="mt-1.5 text-[calc(11.5px*var(--dt))] text-fg/65">{sub}</div>}
    </div>
  );
}

/** Übungen der Einheit, antippen öffnet das Satzprotokoll (Satz, Gewicht, Wdh., RIR – gespeicherte Werte) */
function SetLogList({ session, delay, cmp = [] }: { session: Session; delay: number; /** Vergleich zum letzten Mal – stärker gewordene Übungen werden grün belohnt */ cmp?: ExerciseCompare[] }) {
  const exercises = useStore((x) => x.exercises);
  const [open, setOpen] = useState<string | null>(null);
  const rows = session.exercises.filter((e) => e.sets.some((x) => x.done));
  if (!rows.length) return null;
  return (
    <div className="animate-fade-up rounded-[24px] bg-fg/[0.05] px-4 pb-2 pt-4 ring-1 ring-line/[0.06]" style={{ animationDelay: `${delay}ms` }}>
      <div className="text-[calc(12px*var(--dt))] font-semibold uppercase tracking-wider text-fg/60">Übungen & Sätze</div>
      <ul className="mt-1 divide-y divide-white/[0.06]">
        {rows.map((se) => {
          const ex = exercises.find((e) => e.id === se.exerciseId);
          const sets = se.sets.filter((x) => x.done);
          const isOpen = open === se.uid;
          const unit = ex?.equipment === 'bodyweight' && !sets.some((x) => x.weight) ? null : 'kg';
          const c = cmp.find((x) => x.id === se.exerciseId);
          const up = !!c?.improved;
          // bester Satz der Übung (für die Hervorhebung im Satzprotokoll)
          const bestId = c?.trend === 'up' ? sets.find((x) => (x.weight ?? 0) === c!.best.weight && (x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps) === c!.best.reps)?.id : undefined;
          return (
            <li key={se.uid}>
              <button onClick={() => setOpen(isOpen ? null : se.uid)} className="flex w-full items-center gap-3 py-2.5 text-left" aria-expanded={isOpen}>
                <span className={cn('min-w-0 flex-1 truncate text-[calc(14px*var(--dt))] font-medium', up ? 'text-rec-green' : 'text-fg')}>{ex?.name ?? se.exerciseId}</span>
                {c && <TrendChip c={c} />}
                <span className={cn('tnum shrink-0 text-[calc(12px*var(--dt))]', up ? 'text-rec-green/80' : 'text-fg/65')}>{sets.length} {sets.length === 1 ? 'Satz' : 'Sätze'}</span>
                <span className={cn('shrink-0 text-fg/65 transition', isOpen && 'rotate-180')}>▾</span>
              </button>
              {isOpen && c && <CompareDetail c={c} />}
              {isOpen &&
                (c?.prevBest ? (
                  <CompareTable c={c} sets={sets} bodyweight={!unit} targetRir={se.targetRir} />
                ) : (
                <table className="tnum mb-2 w-full text-left text-[calc(13px*var(--dt))]">
                  <thead>
                    <tr className="text-[calc(11px*var(--dt))] uppercase tracking-wider text-fg/60">
                      <th className="py-1 font-medium">Satz</th>
                      <th className="py-1 font-medium">Gewicht</th>
                      <th className="py-1 font-medium">Wdh.</th>
                      <th className="py-1 text-right font-medium">RIR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sets.map((x, i) => (
                      <tr key={x.id} className={cn('border-t border-line/[0.05]', x.id === bestId && 'font-semibold text-rec-green [&_td]:text-rec-green')}>
                        <td className="py-1.5 text-fg/60">{i + 1}</td>
                        <td className="py-1.5 text-fg">{x.weight != null && (x.weight > 0 || unit) ? `${fmtNum(x.weight, 2)} kg` : 'Körpergewicht'}</td>
                        <td className="py-1.5 text-fg">{x.repsL != null && x.repsR != null && x.repsL !== x.repsR ? `L ${x.repsL} · R ${x.repsR}` : x.reps ?? '–'}</td>
                        <td className="py-1.5 text-right text-fg/70">{rirLabel(x, se.targetRir)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                ))}
            </li>
          );
        })}
      </ul>
      {cmp.some((c) => c.pct != null) && (
        <p className="pb-2 pt-1 text-[calc(11px*var(--dt))] leading-snug text-fg/60">
          % = bester Satz (geschätzte Maximalkraft aus Gewicht × geschafften Wdh.) im Vergleich zur letzten Einheit mit dieser Übung. Grün = stärker – auch wenn nur ein Satz besser war als derselbe Satz beim letzten Mal; weniger Sätze zählen nie als schwächer. Regel je Satz: gleiches Gewicht → jede Wdh. mehr zählt; bis 20 % weniger Gewicht → Kraftschätzung (bei ~10 Wdh. gleichen 2,5 % weniger Gewicht etwa 1 Wdh. mehr aus). Antippen zeigt Verlauf und alle Sätze.
        </p>
      )}
    </div>
  );
}

/** Heute vs. letztes Mal, Satz für Satz: bessere Sätze komplett grün, schlechtere rot; unten die Summe */
/** RIR-Spalte: nur bestätigte Angaben – eine nicht angetippte MV-Vorauswahl erscheint als „–“ */
const rirLabel = (x: SetLog, targetRir: number) => {
  const r = confirmedRir(x, targetRir);
  return r == null ? '–' : r === 0 && x.failure ? 'MV' : r;
};

function CompareTable({ c, sets, bodyweight, targetRir }: { c: ExerciseCompare; sets: SetLog[]; bodyweight: boolean; targetRir: number }) {
  const reps = (x: SetLog) => (x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps ?? 0);
  const fmtSet = (w: number, r: number | string) => (bodyweight && !w ? `${r}` : `${fmtNum(w, 2)} × ${r}`);
  const rows = Math.max(sets.length, c.prevSets.length);
  const sumR = sets.reduce((a, x) => a + reps(x), 0);
  const sumRL = c.prevSets.reduce((a, x) => a + x.reps, 0);
  const vol = sets.reduce((a, x) => a + (x.weight ?? 0) * reps(x), 0);
  const volL = c.prevSets.reduce((a, x) => a + x.weight * x.reps, 0);
  return (
    <table className="tnum mb-2 w-full text-left text-[calc(13px*var(--dt))]" data-testid="compare-table">
      <thead>
        <tr className="text-[calc(11px*var(--dt))] uppercase tracking-wider text-fg/60">
          <th className="w-6 py-1 font-medium">#</th>
          <th className="py-1 font-medium">Heute{bodyweight ? ' (Wdh.)' : ' (kg × Wdh.)'}</th>
          <th className="py-1 pr-2 font-medium">RIR</th>
          <th className="py-1 font-medium">Letztes Mal</th>
          <th className="py-1 text-right font-medium">±</th>
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, i) => {
          const x = sets[i];
          const d = c.setDiffs[i];
          const l = c.prevSets[i];
          const better = d?.verdict === 'better';
          const worse = d?.verdict === 'worse';
          return (
            <tr
              key={x?.id ?? `l${i}`}
              className={cn('border-t border-line/[0.05]', better && 'bg-rec-green/[0.08]', worse && 'bg-rec-red/[0.06]')}
              data-verdict={d?.verdict ?? (x ? 'none' : 'missing')}
            >
              <td className={cn('py-1.5 pl-1', better ? 'text-rec-green' : 'text-fg/65')}>{i + 1}</td>
              <td className={cn('py-1.5 font-semibold', better ? 'text-rec-green' : worse ? 'text-rec-red/90' : 'text-fg', !x && 'font-normal text-fg/60')}>
                {x ? (x.repsL != null && x.repsR != null && x.repsL !== x.repsR ? fmtSet(x.weight ?? 0, `L${x.repsL}/R${x.repsR}`) : fmtSet(x.weight ?? 0, reps(x))) : 'nicht gemacht'}
              </td>
              <td className="py-1.5 pr-2 text-fg/65">{x ? rirLabel(x, targetRir) : ''}</td>
              <td className="py-1.5 text-fg/65">{l ? fmtSet(l.weight, l.reps) : '–'}</td>
              <td className={cn('whitespace-nowrap py-1.5 pr-1 text-right text-[calc(12px*var(--dt))] font-semibold', better ? 'text-rec-green' : worse ? 'text-rec-red/90' : 'text-fg/60')} title={d?.verdict === 'later' ? 'etwas schwächer, aber deutlich später in der Einheit (Vorermüdung)' : d?.despite ? 'besser trotz späterer Position' : undefined}>
                {d?.despite && '💪 '}
                {!x || !d ? '' : d.verdict === 'na' && d.last ? <span className="font-normal" title="Gewicht zu verschieden für einen Kraftvergleich">{`${x.weight! > d.last.weight ? '+' : '−'}${fmtNum(Math.abs((x.weight ?? 0) - d.last.weight), 2)} kg`}</span> : d.verdict === 'later' ? <span className="font-normal">{d.repDiff != null ? `−${Math.abs(d.repDiff)} Wdh.` : `−${fmtNum(Math.abs(d.pct ?? 0), 1)} %`} <span className="text-[calc(11px*var(--dt))]">später</span></span> : d.verdict === 'new' ? <span className="font-normal">neu</span> : d.verdict === 'heavier' && d.last ? <span className="font-normal" title="Mehr Gewicht – geschätzte Kraft etwa gleich (normale Progression nach einer Steigerung)">{`+${fmtNum((x.weight ?? 0) - d.last.weight, 2)} kg`}</span> : d.repDiff != null ? (d.repDiff === 0 ? '=' : `${d.repDiff > 0 ? '+' : '−'}${Math.abs(d.repDiff)} Wdh.`) : `${(d.pct ?? 0) >= 0 ? '+' : '−'}${fmtNum(Math.abs(d.pct ?? 0), 1)} %`}
              </td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr className="border-t border-line/10 text-[calc(12px*var(--dt))] text-fg/60">
          <td className="py-1.5 pl-1">Σ</td>
          <td className="py-1.5">
            {sets.length} {sets.length === 1 ? 'Satz' : 'Sätze'} · {sumR} Wdh.{!bodyweight && vol > 0 ? ` · ${fmtNum(vol, 0)} kg` : ''}
          </td>
          <td />
          <td className="py-1.5">
            {c.prevSets.length} {c.prevSets.length === 1 ? 'Satz' : 'Sätze'} · {sumRL} Wdh.{!bodyweight && volL > 0 ? ` · ${fmtNum(volL, 0)} kg` : ''}
          </td>
          <td className="py-1.5 pr-1 text-right text-fg/60">{sets.length === c.prevSets.length && sumR !== sumRL ? `${sumR > sumRL ? '+' : '−'}${Math.abs(sumR - sumRL)}` : ''}</td>
        </tr>
      </tfoot>
    </table>
  );
}

/** Abzeichen: Veränderung ggü. dem letzten Mal (grün stärker, rot schwächer, grau gleich/neu) */
/** „18:04 – 19:12 Uhr“ (läuft noch → „seit 18:04 Uhr“) */
function timeRange(from: number, to?: number): string {
  const f = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return to ? `${f(from)} – ${f(to)} Uhr` : `seit ${f(from)} Uhr`;
}

function TrendChip({ c }: { c: ExerciseCompare }) {
  if (c.trend === 'na' && !c.improved)
    return (
      <span className="tnum shrink-0 rounded-full bg-fg/[0.07] px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium text-fg/65" title="anderes Gewicht – nicht direkt vergleichbar">
        {fmtNum(c.best.weight, 2)} kg <span className="text-fg/60">· zuletzt {fmtNum(c.prevBest?.weight ?? 0, 2)}</span>
      </span>
    );
  if (c.pct == null) return <span className="shrink-0 rounded-full bg-fg/[0.07] px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium text-fg/60">neu</span>;
  const up = c.trend === 'up';
  const better = c.setDiffs.filter((d) => d.verdict === 'better').length;
  const despite = (c.positionDelta ?? 0) >= 2;
  // etwas schwächer, aber deutlich später in der Einheit → grau, kein Rückgang
  if (c.trend === 'later' && better === 0)
    return (
      <span className="tnum shrink-0 rounded-full bg-fg/[0.07] px-2 py-0.5 text-[calc(11px*var(--dt))] font-medium text-fg/65" title="Vorermüdung durch spätere Position – zählt nicht als Rückgang">
        später in der Einheit
      </span>
    );
  // bester Satz nicht besser, aber einzelne Sätze besser als beim letzten Mal → trotzdem grün
  if (!up && better > 0)
    return (
      <span className="tnum flex shrink-0 items-center gap-0.5 rounded-full bg-rec-green/15 px-2 py-0.5 text-[calc(11.5px*var(--dt))] font-semibold text-rec-green">
        <TrendingUp size={12} /> {better} {better === 1 ? 'Satz' : 'Sätze'} besser
        {despite && ' 💪'}
      </span>
    );
  const down = c.trend === 'down';
  return (
    <span
      className={cn(
        'tnum flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-[calc(11.5px*var(--dt))] font-semibold',
        up ? 'bg-rec-green/15 text-rec-green' : down ? 'bg-rec-red/15 text-rec-red' : 'bg-fg/[0.07] text-fg/65',
      )}
    >
      {up ? <TrendingUp size={12} /> : down ? <TrendingDown size={12} /> : <Minus size={12} />}
      {up && c.weightUp ? `+${fmtNum(c.weightUp, 2)} kg` : `${c.pct > 0 ? '+' : ''}${fmtNum(c.pct, Math.abs(c.pct) < 10 ? 1 : 0)} %`}
      {up && despite && ' 💪'}
    </span>
  );
}

/** Aufgeklappt: bester Satz vs. letztes Mal, Verlauf (Grafik), seit Beginn, Sätze von damals */
function CompareDetail({ c }: { c: ExerciseCompare }) {
  const tone = c.trend === 'up' ? 'up' : c.trend === 'down' ? 'down' : 'flat';
  return (
    <div className="mb-2 flex flex-col gap-2 rounded-2xl bg-fg/[0.04] px-3 py-2.5">
      <div className="min-w-0">
        <div className="tnum text-[calc(12.5px*var(--dt))] leading-snug text-fg/60">
          Bester Satz <span className={cn('font-semibold', tone === 'up' ? 'text-rec-green' : tone === 'down' ? 'text-rec-red' : 'text-fg')}>{setTxt(c, c.best)}</span>
          {c.prevBest ? (
            <>
              {' '}· zuletzt {setTxt(c, c.prevBest)} ({fmtShortDay(c.prevBest.date)})
            </>
          ) : (
            <> · erstes Mal – Startwert gesetzt</>
          )}
        </div>
        {c.prevBest && (
          <div className="tnum mt-0.5 text-[calc(11.5px*var(--dt))] leading-snug text-fg/60">
            {fmtShortDay(c.prevBest.date)}: {c.prevSets.map((x) => setTxt(c, x)).join(' · ')}
            {c.volumePct != null && Math.abs(c.volumePct) >= 1 && (
              <span className={c.volumePct > 0 ? 'text-rec-green' : ''}>{` · Volumen ${c.volumePct > 0 ? '+' : ''}${fmtNum(c.volumePct, 0)} %`}</span>
            )}
          </div>
        )}
        {c.first && Math.abs(c.first.pct) >= 1 && (
          <div className={cn('tnum mt-0.5 text-[calc(11.5px*var(--dt))]', c.first.pct > 0 ? 'text-rec-green/90' : 'text-fg/60')}>
            seit {fmtDate(c.first.date)}: {c.first.pct > 0 ? '+' : ''}
            {fmtNum(c.first.pct, 0)} %
          </div>
        )}
      </div>
      {c.sameWeight && (
        <div className="tnum -mt-1 text-[calc(12px*var(--dt))] text-fg/60">
          Gleiches Gewicht: {fmtNum(c.sameWeight.weight)} kg × <b className={c.sameWeight.reps >= c.sameWeight.prevReps ? 'text-rec-green' : 'text-fg'}>{c.sameWeight.reps}</b> heute vs. × {c.sameWeight.prevReps} zuletzt
        </div>
      )}
      {c.notes.length > 0 && (
        <ul className="-mt-1 flex flex-col gap-0.5 text-[calc(11.5px*var(--dt))] text-fg/60" data-testid="compare-notes">
          {c.notes.map((n) => (
            <li key={n}>ⓘ {n}</li>
          ))}
        </ul>
      )}
      {c.historyPts.length >= 2 && (
        <ScrubChart
          dark
          height={64}
          tone={tone === 'up' ? 'green' : tone === 'down' ? 'red' : 'muted'}
          unit={c.weighted ? ' kg' : ''}
          digits={c.weighted ? 1 : 0}
          valueLabel={c.weighted ? 'e1RM' : 'Wdh.'}
          points={c.historyPts.map((p, i, a) => ({
            label: i === a.length - 1 ? 'Heute' : fmtShortDay(p.date),
            value: p.value,
            detail: setTxt(c, p.best),
            pr: i > 0 && p.value > Math.max(...a.slice(0, i).map((x) => x.value)) * 1.001,
          }))}
        />
      )}
    </div>
  );
}

/** „Wie war's?“ – ein Tipp bewertet die ganze Einheit (Session-RPE); daraus wird die Trainingslast */
function RateSession({ session }: { session: Session }) {
  const mutate = useStore((x) => x.mutate);
  const vibrate = useStore((x) => x.settings.vibrate);
  const cur = session.rpe;
  const load = sessionLoad(session);
  const lbl = rpeLabel(cur);
  return (
    <div className="flex animate-fade-up flex-col gap-2.5 rounded-2xl bg-fg/[0.05] px-4 py-3 ring-1 ring-line/[0.06]" style={{ animationDelay: '320ms' }} data-testid="rate-session">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[calc(14px*var(--dt))] font-semibold">Wie war&apos;s?</span>
        <span className="text-[calc(11.5px*var(--dt))] text-fg/60">{cur == null ? 'ganze Einheit, ein Tipp' : `${lbl?.label} · Last ${load} AU`}</span>
      </div>
      <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Anstrengung der Einheit">
        {RPE_SCALE.map((o) => {
          const on = cur === o.value;
          return (
            <button
              key={o.value}
              role="radio"
              aria-checked={on}
              aria-label={o.label}
              onClick={() => {
                if (vibrate) navigator.vibrate?.(10);
                mutate((d) => {
                  const x = d.sessions.find((y) => y.id === session.id);
                  if (!x) return;
                  x.rpe = o.value;
                  x.rpeAt = Date.now();
                });
              }}
              className={cn(
                'flex flex-col items-center gap-1 rounded-xl py-2 text-[calc(11px*var(--dt))] font-medium transition active:scale-95',
                on ? 'scale-105 bg-fg text-bg shadow-[0_0_16px_rgb(var(--fg)/0.35)]' : 'bg-fg/[0.06] text-fg/60',
                cur != null && !on && 'opacity-60',
              )}
            >
              <span className="text-[calc(22px*var(--dt))] leading-none">{o.emoji}</span>
              {o.label}
            </button>
          );
        })}
      </div>
      {cur != null && cur >= 9 && <p className="text-[calc(11.5px*var(--dt))] text-fg/65">Notiert – die nächste Einheit innerhalb von 48 h plant etwas weniger Volumen für mehr Erholung.</p>}
    </div>
  );
}

const setTxt = (c: ExerciseCompare, b: { weight: number; reps: number }) => (c.weighted ? `${fmtNum(b.weight)} kg × ${b.reps}` : `${b.reps} Wdh.`);

/** anschauliche Vergleiche fürs bewegte Gewicht */
function tonnageFact(kg: number): string | null {
  if (kg < 300) return null;
  if (kg >= 2400) return `so viel wie ${fmtNum(kg / 1200, 1)} Kleinwagen (à ~1,2 t)`;
  return `so viel wie ${fmtNum(kg / 480, 1)} Konzertflügel (à ~480 kg)`;
}

/** Großer Abschluss-Screen nach dem Training (auch später aus der Übersicht aufrufbar) */
export function SessionComplete({ session, prs, onClose, review }: { session: Session; prs?: string[]; onClose: () => void; /** Rückblick auf ein vergangenes Training (aus „Letzte Trainings“) */ review?: boolean }) {
  const s = useStore();
  const go = useRouter((r) => r.go);
  const st = useMemo(() => sessionStats(session, s.sessions, s.exercises), [session, s.sessions, s.exercises]);
  const records = prs ?? session.prs ?? [];
  const planned = st.plannedSets && st.plannedSets > 0 ? st.plannedSets : st.sets;
  const ratio = planned ? Math.min(1, st.sets / planned) : 1;
  const ringV = useCountUp(ratio, 1100, 150);
  const cmp = useMemo(() => exerciseComparison(session, s.sessions, s.exercises), [session, s.sessions, s.exercises]);
  const withPrev = cmp.filter((c) => c.pct != null);
  const compared = cmp.filter((c) => c.prevBest);
  const stronger = compared.filter((c) => c.improved).length;
  const avgPct = withPrev.length ? withPrev.reduce((a, c) => a + c.pct!, 0) / withPrev.length : null;
  const bw = bodyWeightAt(s.body, session.date);
  const kcal = estimateKcal(st.durationMin, bw.kg);
  const tut = Math.round((st.reps * 3) / 60);
  const fact = tonnageFact(st.volume);
  const week = sessionsThisWeek(s.sessions, session.date);
  const streak = streakInfo(s.sessions, s.settings.sessionsPerWeek, session.date);
  // Wochen-Aufgaben, die genau diese Einheit erledigt hat (Ziele wie auf der Übersicht)
  const spw = usePlan().spw;
  const toast = useToast((t) => t.show);
  const questsDone = useMemo(() => {
    const data = s as unknown as AppData;
    const tgt = (m: MuscleId) => personalTarget(data, m, spw);
    const before = weeklyQuests({ ...data, sessions: s.sessions.filter((x) => x.id !== session.id) }, tgt, session.date);
    const after = weeklyQuests(data, tgt, session.date);
    return { all: after, fresh: after.filter((q) => q.done && !before.find((b) => b.id === q.id)?.done) };
  }, [s.sessions, s.exercises, s.settings, spw, session.id, session.date]); // eslint-disable-line react-hooks/exhaustive-deps
  const goal = streak.goal;
  const fills = useMemo(() => {
    const max = Math.max(1, ...st.muscles.map((m) => m.sets));
    const out: Partial<Record<MuscleId, string>> = {};
    for (const m of st.muscles) out[m.muscle] = `rgb(var(--rec-green) / ${(0.5 + 0.5 * (m.sets / max)).toFixed(2)})`;
    return out;
  }, [st.muscles]);

  const highlights: { icon: ReactNode; text: ReactNode; tone?: 'gold' | 'green' }[] = [];
  for (const p of records) highlights.push({ icon: <Trophy size={16} />, text: p, tone: 'gold' });
  if (st.bestGain) highlights.push({ icon: <TrendingUp size={16} />, text: <><b>{st.bestGain.name}</b> {fmtNum(st.bestGain.pct, 1)} % stärker als letztes Mal (bester Satz)</>, tone: 'green' });
  if (st.prev?.volumePct != null && st.prev.volumePct >= 3)
    highlights.push({
      icon: <BarChart3 size={16} />,
      text: <>{st.prev.volumePct > 0 ? '+' : ''}{fmtNum(st.prev.volumePct, 0)} % Volumen ggü. dem letzten „{session.title.split(' (')[0]}“ ({relDayLabel(st.prev.date).split(',')[0]})</>,
      tone: 'green',
    });
  // Highlights zeigen nur Positives – Verbesserungshinweise stehen bei den Übungen
  if (st.avgRir != null && st.avgRir <= 2.2)
    highlights.push({
      icon: <Flame size={16} />,
      text: <>Ø {fmtNum(st.avgRir, 1)} RIR – nah genug am Versagen, genau der Bereich für maximalen Reiz</>,
      tone: 'green',
    });

  // Nach unten wischen schließt die Auswertung (nur wenn ganz nach oben gescrollt)
  const swipe = useSwipeDismiss(onClose, { selfScroll: true });
  const title = review ? session.title.split(' (')[0] : records.length ? 'Neue Rekorde!' : ratio >= 0.999 ? 'Training geschafft!' : 'Gut gemacht!';

  return (
    <div ref={swipe.ref} style={swipe.style} className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-bg text-fg" role="dialog" aria-modal="true" aria-label="Trainingsabschluss">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(60%_55%_at_50%_20%,rgba(61,220,151,0.28),transparent_70%)]" />
      <div className="relative mx-auto flex min-h-full max-w-md flex-col gap-5 px-5 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] pt-[calc(env(safe-area-inset-top,0px)+16px)]">
        <div className="flex justify-end">
          <button onClick={onClose} aria-label="Schließen" className="grid h-10 w-10 place-items-center rounded-full bg-fg/10">
            <X size={18} />
          </button>
        </div>

        {/* Ring + Titel */}
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="relative grid h-40 w-40 place-items-center">
            <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90 drop-shadow-[0_0_18px_rgba(61,220,151,0.55)]">
              <circle cx="60" cy="60" r="52" fill="none" stroke="rgb(var(--fg)/0.08)" strokeWidth="9" />
              <circle
                cx="60"
                cy="60"
                r="52"
                fill="none"
                stroke="url(#done-grad)"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 52}
                strokeDashoffset={2 * Math.PI * 52 * (1 - ringV)}
              />
              <defs>
                <linearGradient id="done-grad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#0b8f5a" />
                  <stop offset="55%" stopColor="#3ddc97" />
                  <stop offset="100%" stopColor="#ecfff4" />
                </linearGradient>
              </defs>
            </svg>
            <div className="flex flex-col items-center">
              <div className="grid h-14 w-14 animate-fade-up place-items-center rounded-full bg-rec-green text-black shadow-[0_0_30px_rgba(61,220,151,0.7)]" style={{ animationDelay: '700ms' }}>
                <Check size={30} strokeWidth={3} />
              </div>
              <div className="tnum mt-2 text-[calc(13px*var(--dt))] font-semibold text-fg/70">
                {st.sets}/{planned} Sätze
              </div>
            </div>
          </div>
          <div className="animate-fade-up" style={{ animationDelay: '200ms' }}>
            <h1 className="text-[calc(32px*var(--dt))] font-bold leading-tight tracking-tight">{title}</h1>
            <p className="mt-1 text-[calc(14px*var(--dt))] text-fg/60">
              {review ? relDayLabel(session.date) : `${session.title.split(' (')[0]} · ${relDayLabel(session.date).split(',')[0]}`} · {st.exercises} {st.exercises === 1 ? 'Übung' : 'Übungen'}
            </p>
            <p className="tnum mt-0.5 text-[calc(13px*var(--dt))] text-fg/60">{timeRange(session.startedAt, session.endedAt)}</p>
          </div>
        </div>

        {/* Kennzahlen */}
        <div className="grid grid-cols-2 gap-2.5">
          <Tile icon={<Clock size={12} />} label="Dauer" delay={250} sub={session.backfill ? 'nachgetragen · aus der Satzzahl geschätzt' : session.estMinutes ? `geplant ~${fmtMin(session.estMinutes)}` : undefined}>
            {session.backfill && '~'}
            {st.durationMin >= 60 ? (
              <>
                {Math.floor(st.durationMin / 60)} <span className="text-[calc(15px*var(--dt))] text-fg/60">h</span> {st.durationMin % 60 ? <>{st.durationMin % 60} <span className="text-[calc(15px*var(--dt))] text-fg/60">min</span></> : null}
              </>
            ) : (
              <>
                <Count value={st.durationMin} /> <span className="text-[calc(15px*var(--dt))] text-fg/60">min</span>
              </>
            )}
          </Tile>
          <Tile icon={<Flame size={12} />} label="Kalorien" delay={275} sub={`geschätzt · ${fmtNum(bw.kg)} kg${bw.measured ? '' : ' (angen.)'}`}>
            ~<Count value={kcal} /> <span className="text-[calc(15px*var(--dt))] text-fg/60">kcal</span>
          </Tile>
          <Tile icon={<Dumbbell size={12} />} label={st.volume > 0 ? 'Volumen' : 'Wiederholungen'} delay={300} good={(st.prev?.volumePct ?? 0) >= 3} sub={st.volume > 0 ? 'Gewicht × Wdh.' : 'mit Körpergewicht'}>
            {st.volume <= 0 ? (
              <Count value={st.reps} />
            ) : st.volume >= 1000 ? (
              <>
                <Count value={st.volume / 1000} digits={1} /> <span className="text-[calc(15px*var(--dt))] text-fg/60">t</span>
              </>
            ) : (
              <>
                <Count value={st.volume} /> <span className="text-[calc(15px*var(--dt))] text-fg/60">kg</span>
              </>
            )}
          </Tile>
          <Tile icon={<Layers size={12} />} label="Sätze" delay={350} sub={`${st.reps} Wiederholungen`}>
            <Count value={st.sets} />
          </Tile>
          <Tile icon={<Hourglass size={12} />} label="Pausen" delay={400} sub={st.avgGapSec != null ? `Ø ${fmtMinSec(st.avgGapSec)} von Satz zu Satz` : 'Wird ab jetzt pro Satz gemessen'}>
            {st.restMin != null ? (
              <>
                <Count value={st.restMin} /> <span className="text-[calc(15px*var(--dt))] text-fg/60">min</span>
              </>
            ) : (
              '–'
            )}
          </Tile>
          <Tile icon={<TrendingUp size={12} />} label="Stärker" delay={450} good={stronger >= 1} sub={stronger >= 1 ? `${stronger === 1 ? 'Übung' : 'Übungen'} stärker als letztes Mal` : avgPct != null ? `Ø ${avgPct > 0 ? '+' : ''}${fmtNum(avgPct, 1)} % ggü. letztem Mal` : 'Vergleich ab dem 2. Mal'}>
            {compared.length ? (
              <>
                <Count value={stronger} /> <span className="text-[calc(15px*var(--dt))] text-fg/60">/ {compared.length}</span>
              </>
            ) : (
              '–'
            )}
          </Tile>
        </div>

        {/* Wie war's? – Session-RPE */}
        <RateSession session={session} />

        {/* Highlights */}
        {highlights.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="text-[calc(12px*var(--dt))] font-semibold uppercase tracking-wider text-fg/60">Highlights</div>
            {highlights.slice(0, 5).map((h, i) => (
              <div
                key={i}
                className={cn(
                  'flex animate-fade-up items-start gap-3 rounded-2xl px-3.5 py-3 text-[calc(14px*var(--dt))] leading-snug ring-1',
                  h.tone === 'gold' ? 'bg-gold/10 text-gold ring-gold/30' : h.tone === 'green' ? 'bg-rec-green/10 text-fg ring-rec-green/25' : 'bg-fg/[0.05] text-fg/85 ring-line/[0.06]',
                )}
                style={{ animationDelay: `${500 + i * 80}ms` }}
              >
                <span className={cn('mt-0.5 shrink-0', h.tone === 'green' ? 'text-rec-green' : h.tone === 'gold' ? '' : 'text-fg/60')}>{h.icon}</span>
                <span>{h.text}</span>
              </div>
            ))}
          </div>
        )}

        {/* Satzprotokoll: alle Übungen dieser Einheit mit den damals gespeicherten Sätzen */}
        <SetLogList session={session} delay={560} cmp={cmp} />

        {/* Fakten */}
        {(fact || st.reps > 0) && (
          <div className="flex animate-fade-up flex-col gap-1.5 rounded-2xl bg-fg/[0.05] px-4 py-3 text-[calc(13px*var(--dt))] text-fg/75 ring-1 ring-line/[0.06]" style={{ animationDelay: '680ms' }}>
            {fact && (
              <div>
                <b className="text-fg">{st.volume >= 1000 ? `${fmtNum(st.volume / 1000, 1)} t` : `${fmtNum(st.volume, 0)} kg`}</b> bewegt – {fact}
              </div>
            )}
            {st.reps > 0 && (
              <div>
                <b className="text-fg">~{tut} min</b> unter Spannung ({st.reps} Wdh. × ~3 s)
              </div>
            )}
            <div className="text-[calc(11px*var(--dt))] text-fg/60">
              Kalorien: MET {KCAL_MET} × {fmtNum(bw.kg)} kg × {fmtMin(st.durationMin)} – grobe Schätzung, keine Messung.
            </div>
          </div>
        )}

        {/* Trainierte Muskeln */}
        {st.muscles.length > 0 && (
          <div className="animate-fade-up rounded-[24px] bg-fg/[0.05] p-4 ring-1 ring-line/[0.06]" style={{ animationDelay: '700ms' }}>
            <div className="text-[calc(12px*var(--dt))] font-semibold uppercase tracking-wider text-fg/60">Trainiert</div>
            <FigureFrame className="mt-3">
              <MuscleFigure fills={fills} className="w-full" />
            </FigureFrame>
            <div className="mt-3">
              <ul className="flex min-w-0 flex-col gap-1.5">
                {st.muscles.slice(0, 7).map((m) => (
                  <li key={m.muscle} className="flex items-center gap-2 text-[calc(12.5px*var(--dt))]">
                    <span className="w-[88px] shrink-0 truncate text-fg/80">{MUSCLE[m.muscle].short}</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-fg/10">
                      <span className="block h-full rounded-full bg-rec-green" style={{ width: `${Math.min(100, (m.sets / Math.max(...st.muscles.map((x) => x.sets))) * 100)}%` }} />
                    </span>
                    <span className="tnum w-7 text-right text-fg/60">{fmtNum(m.sets)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* Wochen-Aufgaben */}
        {questsDone.fresh.length > 0 && (
          <div className="flex animate-fade-up flex-col gap-1.5 rounded-2xl bg-rec-green/10 px-4 py-3 text-[calc(13.5px*var(--dt))] ring-1 ring-rec-green/30" style={{ animationDelay: '760ms' }} data-testid="quests-fresh">
            <div className="text-[calc(11px*var(--dt))] font-semibold uppercase tracking-wider text-rec-green">Wochen-Aufgabe geschafft</div>
            {questsDone.fresh.map((q) => (
              <div key={q.id} className="flex items-center gap-2">
                <span className="grid h-5 w-5 place-items-center rounded-full bg-rec-green text-[calc(11px*var(--dt))] font-bold text-black">✓</span>
                {q.title}
              </div>
            ))}
            <div className="text-[calc(12px*var(--dt))] text-fg/65">
              {questsDone.all.filter((q) => q.done).length}/{questsDone.all.length} Aufgaben diese Woche erledigt
            </div>
          </div>
        )}

        {/* Woche */}
        <div className="flex animate-fade-up items-center gap-3 rounded-2xl bg-fg/[0.05] px-4 py-3 text-[calc(13.5px*var(--dt))] ring-1 ring-line/[0.06]" style={{ animationDelay: '800ms' }}>
          <Repeat2 size={18} className="shrink-0 text-fg/60" />
          <span>
            {week === goal ? (
              <>
                <b className="text-rec-green">Wochenziel erreicht!</b> Serie: <b>{streak.weeks} {streak.weeks === 1 ? 'Woche' : 'Wochen'}</b> 🔥
              </>
            ) : week < goal ? (
              <>
                <b>{week}.</b> Einheit diese Woche · noch {goal - week} bis zum Wochenziel{streak.weeks > 0 && <> – dann <b>{streak.weeks + 1} Wochen</b> Serie 🔥</>}
              </>
            ) : (
              <>
                <b>{week}.</b> Einheit diese Woche – Bonus · Serie: <b>{streak.weeks} {streak.weeks === 1 ? 'Woche' : 'Wochen'}</b> 🔥
              </>
            )}
          </span>
        </div>

        {/* Cardio danach (Laufband & Co.) – auch nach dem Speichern noch eintragbar */}
        <div className="rounded-2xl bg-fg/[0.05] p-3.5">
          <CardioQuick date={session.date} />
        </div>

        <div className="mt-auto flex flex-col gap-2 pt-2">
          {!review && (
            <>
              <BackupButton dark />
              <p className="-mt-0.5 mb-1 text-center text-[calc(11.5px*var(--dt))] text-fg/60">Speichert alle Daten als Datei, z. B. in „Dateien“ oder iCloud Drive.</p>
            </>
          )}
          <button onClick={onClose} className="h-14 rounded-full bg-fg text-[calc(16px*var(--dt))] font-semibold text-bg active:scale-[0.99]">
            {review ? 'Schließen' : 'Fertig'}
          </button>
          <button
            onClick={() => {
              onClose();
              go('statistik');
            }}
            className="h-12 rounded-full text-[calc(14px*var(--dt))] font-medium text-fg/70"
          >
            Alle Statistiken ansehen
          </button>
          <button
            onClick={() => {
              onClose();
              withUndo('Training gelöscht', ['sessions', 'deleted', 'timer'], () => {
                s.deleteSession(session.id);
                if (s.timer) s.stopTimer();
              });
            }}
            className="h-11 rounded-full text-[calc(13.5px*var(--dt))] font-medium text-rec-red/80" data-testid="delete-session">
            Training löschen
          </button>
        </div>
      </div>
    </div>
  );
}
