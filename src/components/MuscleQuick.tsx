import { useMemo } from 'react';
import { Dumbbell, Play } from 'lucide-react';
import { useStore } from '../lib/store';
import { useMuscleStates, usePlan, useRouter, useToast } from '../lib/hooks';
import { MUSCLE, RECOVERY_COLORS } from '../lib/muscles';
import { recoveryInfo } from '../engine/fatigue';
import { personalTarget, optimalSetsFor } from '../engine/planner';
import { lastForMuscle, pickForMuscle } from '../engine/muscleQuick';
import { cn, dateKey, fmtNum, fmtShortDay } from '../lib/utils';
import type { AppData, MuscleId } from '../lib/types';
import { Button, Sheet } from './ui';
import { unlockAudio } from './RestTimer';
import { haptic } from '../lib/gestures';

/**
 * Kurzinfo nach Tipp auf einen Muskel in der Körperfigur: Erholung, Sätze diese Woche (vs. Ziel), letzte Übung –
 * und „Jetzt trainieren“: fügt die passende Übung ins laufende Training ein oder startet ein kurzes Training dafür.
 */
export function MuscleQuick({ muscle, onClose }: { muscle: MuscleId | null; onClose: () => void }) {
  const s = useStore();
  const data = s as unknown as AppData;
  const { states } = useMuscleStates();
  const plan = usePlan();
  const go = useRouter((r) => r.go);
  const toast = useToast((t) => t.show);
  const today = dateKey();
  const active = s.sessions.find((x) => x.status === 'active');
  const info = useMemo(() => {
    if (!muscle) return null;
    const st = states[muscle];
    const target = personalTarget(data, muscle, plan.spw);
    const pain = s.checkIns[today]?.pain;
    const inSession = active?.exercises.map((e) => e.exerciseId) ?? [];
    const picks = pickForMuscle(data, muscle, { today, home: active?.location === 'home', pain, exclude: inSession });
    return { st, rec: recoveryInfo(st), target, last: lastForMuscle(data, muscle), picks };
  }, [muscle, states, plan.spw, s.sessions, s.exercises, s.checkIns, active?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!muscle || !info) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  const meta = MUSCLE[muscle];
  const { st, rec, target, last, picks } = info;
  const pct = target ? Math.min(1, st.vol7 / target) : 0;
  const tired = rec.level !== 'idle' && rec.level !== 'recovered';
  const start = () => {
    if (!picks.length) return;
    unlockAudio();
    haptic(12);
    if (active) {
      const ex = picks[0];
      s.addExerciseToSession(active.id, ex, undefined, optimalSetsFor(data, ex, active.id).sets);
      toast(`${ex.name} zum laufenden Training hinzugefügt`);
    } else {
      const sid = s.startSession(null, `${meta.label} – Kurztraining`);
      for (const ex of picks) s.addExerciseToSession(sid, ex, undefined, Math.max(2, optimalSetsFor(data, ex, sid).sets));
      toast(`Kurztraining ${meta.label} gestartet`);
    }
    onClose();
    go('training');
  };
  return (
    <Sheet
      open={!!muscle}
      onClose={onClose}
      title={meta.label}
      footer={
        picks.length ? (
          <Button variant={tired ? 'secondary' : 'primary'} size="lg" className="w-full" onClick={start}>
            <Play size={16} fill="currentColor" /> {active ? `${picks[0].name} ins Training einfügen` : 'Jetzt trainieren'}
          </Button>
        ) : (
          <p className="text-center text-[calc(12.5px*var(--dt))] text-muted">Keine passende Übung verfügbar (gesperrt, pausiert oder Beschwerden).</p>
        )
      }
    >
      <div className="flex flex-col gap-3" data-testid="muscle-quick">
        <div className="flex items-center gap-3 rounded-2xl bg-raised px-3.5 py-3">
          <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: st.color === 'gray' ? 'rgb(var(--line) / 0.3)' : RECOVERY_COLORS[st.color] }} />
          <div className="min-w-0 flex-1">
            <div className="text-[calc(14px*var(--dt))] font-semibold">{rec.label}</div>
            <div className="text-[calc(12px*var(--dt))] text-muted">{rec.advice}</div>
          </div>
        </div>
        <div className="rounded-2xl bg-raised px-3.5 py-3">
          <div className="flex items-baseline justify-between text-[calc(13px*var(--dt))]">
            <span className="text-muted">Sätze letzte 7 Tage</span>
            <span className="tnum">
              <b className={cn(pct >= 0.95 && 'text-rec-green')}>{fmtNum(st.vol7)}</b>
              <span className="text-muted"> / {fmtNum(target)} Ziel</span>
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-bg">
            <div className={cn('h-full rounded-full', pct >= 0.95 ? 'bg-rec-green' : 'bg-accent')} style={{ width: `${pct * 100}%` }} />
          </div>
          <div className="tnum mt-1.5 text-[calc(11.5px*var(--dt))] text-muted">
            {fmtNum(st.direct7)} direkt + {fmtNum(st.indirect7)} indirekt (halb gezählt)
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-raised px-3.5 py-3 text-[calc(13px*var(--dt))]">
          <Dumbbell size={16} className="shrink-0 text-muted" />
          {last ? (
            <span className="min-w-0">
              Zuletzt: <b>{last.name}</b>
              <span className="tnum text-muted">
                {' '}
                · {fmtShortDay(last.date)}
                {last.weight > 0 ? ` · ${fmtNum(last.weight)} kg × ${last.reps}` : ` · ${last.reps} Wdh.`}
              </span>
            </span>
          ) : (
            <span className="text-muted">Noch nicht direkt trainiert.</span>
          )}
        </div>
        {picks.length > 0 && (
          <p className="text-[calc(12px*var(--dt))] text-muted">
            {active ? 'Wird ans Ende deines laufenden Trainings gehängt' : `Kurztraining: ${picks.map((p) => p.name).join(' + ')}`}
            {tired ? ' – Achtung: laut Schätzung noch nicht ganz erholt.' : '.'}
          </p>
        )}
      </div>
    </Sheet>
  );
}
