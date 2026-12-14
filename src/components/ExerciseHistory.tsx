import { confirmedRir } from '../engine/style';
import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Exercise, Session } from '../lib/types';
import { cn, e1rm, fmtNum, fmtShortDay } from '../lib/utils';
import { ScrubChart } from './ScrubChart';
import { SideBalance } from './SideBalance';

/** Verlauf einer Übung: letzte Einheiten mit allen Sätzen, RIR, e1RM und Vergleichbarkeits-Hinweisen */
export function ExerciseHistory({ ex, sessions, excludeSessionId }: { ex: Exercise; sessions: Session[]; excludeSessionId?: string }) {
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => {
    const out: { date: string; sets: { w: number; r: number; rir: number | null }[]; e1: number; avgRir: number | null; excluded: boolean; reason?: string }[] = [];
    for (const s of [...sessions].sort((a, b) => b.startedAt - a.startedAt)) {
      if (s.status !== 'done' || s.id === excludeSessionId) continue;
      for (const se of s.exercises) {
        if (se.exerciseId !== ex.id || se.skipped) continue;
        const sets = se.sets.filter((x) => x.done && x.reps).map((x) => ({ w: x.weight ?? 0, r: x.repsL != null && x.repsR != null ? Math.min(x.repsL, x.repsR) : x.reps!, rir: confirmedRir(x, se.targetRir) }));
        if (!sets.length) continue;
        const rirs = sets.map((x) => x.rir).filter((x): x is number => x != null);
        out.push({
          date: s.date,
          sets,
          e1: Math.max(...sets.map((x) => e1rm(x.w, x.r))),
          avgRir: rirs.length ? rirs.reduce((a, b) => a + b, 0) / rirs.length : null,
          excluded: !!se.excluded,
          reason: se.declineReason,
        });
      }
      if (out.length >= 12) break;
    }
    return out;
  }, [sessions, ex.id, excludeSessionId]);
  // Kurve: gewertete Einheiten (alt → neu), Rekord = höher als alle davor
  const chart = useMemo(() => {
    const pts = rows.filter((r) => !r.excluded).slice().reverse();
    return pts.map((r, i) => {
      const best = r.sets.reduce((a, x) => (e1rm(x.w, x.r) > e1rm(a.w, a.r) ? x : a), r.sets[0]);
      return { label: fmtShortDay(r.date), value: r.e1, detail: `${fmtNum(best.w)} kg × ${best.r}`, pr: i > 0 && r.e1 > Math.max(...pts.slice(0, i).map((x) => x.e1)) * 1.005 };
    });
  }, [rows]);
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.e1), 1);
  const list = rows.slice(0, 6);
  return (
    <div className="rounded-2xl bg-raised">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-3.5 py-2.5 text-[calc(13px*var(--dt))] font-medium" aria-expanded={open}>
        Verlauf ({rows.length} {rows.length === 1 ? 'Einheit' : 'Einheiten'})
        <ChevronDown size={16} className={cn('text-muted transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="flex flex-col gap-2 px-3.5 pb-3">
          {chart.length >= 2 && <ScrubChart points={chart} unit=" kg" height={84} className="mb-1" />}
          {list.map((r, i) => {
            const prev = rows[i + 1];
            const notes: string[] = [];
            if (r.excluded) notes.push(r.reason === 'device' ? 'anderes Gerät – nicht gewertet' : r.reason === 'typo' ? 'Eingabefehler – nicht gewertet' : 'nicht gewertet');
            if (prev && prev.sets.length !== r.sets.length) notes.push(`${r.sets.length} statt ${prev.sets.length} Sätze`);
            if (prev && r.avgRir != null && prev.avgRir != null && Math.abs(r.avgRir - prev.avgRir) >= 1.5) notes.push(`andere Anstrengung (Ø ${fmtNum(r.avgRir, 1)} vs. ${fmtNum(prev.avgRir, 1)} RIR)`);
            // stärker als beim letzten Mal (gewertete Einheiten) → grün
            const up = !!prev && !r.excluded && !prev.excluded && r.e1 > prev.e1 * 1.005;
            return (
              <div key={r.date + i} className={cn('flex flex-col gap-1 text-[calc(12.5px*var(--dt))]', r.excluded && 'opacity-50')}>
                <div className="flex items-center gap-2">
                  <span className="w-16 shrink-0 text-muted">{fmtShortDay(r.date)}</span>
                  <span className="tnum min-w-0 flex-1 truncate">{r.sets.map((x) => `${fmtNum(x.w)}×${x.r}`).join(' · ')}</span>
                  <span className={cn('tnum shrink-0', r.avgRir != null && r.avgRir <= 2.2 ? 'text-rec-green' : 'text-muted')}>{r.avgRir != null ? `RIR ${fmtNum(r.avgRir, 1)}` : ''}</span>
                </div>
                <div className="flex items-center gap-2 pl-[4.5rem]">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg">
                    <span className={cn('block h-full rounded-full', up ? 'bg-rec-green' : 'bg-accent')} style={{ width: `${(r.e1 / max) * 100}%` }} />
                  </span>
                  <span className={cn('tnum w-16 shrink-0 text-right text-[calc(11.5px*var(--dt))]', up ? 'font-semibold text-rec-green' : 'text-muted')}>e1RM {fmtNum(r.e1, 1)}</span>
                </div>
                {notes.length > 0 && <div className="pl-[4.5rem] text-[calc(11px*var(--dt))] text-muted">eingeschränkt vergleichbar: {notes.join(', ')}</div>}
              </div>
            );
          })}
          {ex.unilateral && (
            <div className="mt-1 border-t border-line/[0.06] pt-2.5">
              <SideBalance ex={ex} sessions={sessions} compact />
            </div>
          )}
          <p className="text-[calc(11px*var(--dt))] text-muted">e1RM = geschätzte Maximalkraft aus Gewicht und geschafften Wdh. (bei einseitigen Übungen die schwächere Seite) – macht Einheiten mit unterschiedlichen Gewichten vergleichbar. Stagnation erkennt die App erst über mindestens 3 Einheiten, nie aus einer einzelnen schwächeren.</p>
        </div>
      )}
    </div>
  );
}
