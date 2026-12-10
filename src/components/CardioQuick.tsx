import { useState } from 'react';
import { X } from 'lucide-react';
import { useStore } from '../lib/store';
import { useToast } from '../lib/hooks';
import { ACTIVITY_TYPES, GYM_CARDIO, INTENSITY, type ActivityType } from '../engine/activities';
import type { Activity } from '../lib/types';
import { cn } from '../lib/utils';
import { Button } from './ui';

const LABEL: Partial<Record<ActivityType, string>> = { bike: 'Rad/Ergometer' };
const MINUTES = [5, 10, 15, 20, 30];

/**
 * Cardio am Ende des Trainings (Laufband, Rad, Crosstrainer …) – mit wenigen Tipps eingetragen.
 * Zählt als Aktivität des Trainingstags (für Erholung und Wochenrückblick), nicht als Krafttraining.
 */
export function CardioQuick({ date }: { date: string }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [type, setType] = useState<ActivityType>('treadmill');
  const [min, setMin] = useState(10);
  const [intensity, setIntensity] = useState<Activity['intensity']>('light');
  const done = (s.activities ?? []).filter((a) => a.date === date && !a.planned && GYM_CARDIO.includes(a.type as ActivityType));
  const name = (t: string) => LABEL[t as ActivityType] ?? ACTIVITY_TYPES[t as ActivityType]?.label ?? t;
  return (
    <div className="flex flex-col gap-2.5" data-testid="cardio-quick">
      <div className="text-[calc(14px*var(--dt))] font-semibold">Cardio dazu?</div>
      {done.length > 0 && (
        <ul className="flex flex-col gap-1" data-testid="cardio-done">
          {done.map((a) => (
            <li key={a.id} className="flex items-center gap-2 rounded-xl bg-rec-green/10 px-3 py-2 text-[calc(13px*var(--dt))]">
              <span>{ACTIVITY_TYPES[a.type as ActivityType]?.emoji}</span>
              <span className="min-w-0 flex-1">
                {name(a.type)} · {a.minutes} min · {INTENSITY[a.intensity].label}
              </span>
              <button aria-label={`${name(a.type)} entfernen`} onClick={() => s.mutate((d) => void (d.activities = (d.activities ?? []).filter((x) => x.id !== a.id)))} className="text-muted">
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Gerät">
        {GYM_CARDIO.map((t) => (
          <button key={t} role="radio" aria-checked={type === t} onClick={() => setType(t)} className={cn('h-9 rounded-full px-3 text-[calc(12.5px*var(--dt))] font-medium', type === t ? 'bg-fg text-bg' : 'bg-bg text-muted')}>
            {ACTIVITY_TYPES[t].emoji} {name(t)}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Dauer">
        {MINUTES.map((m) => (
          <button key={m} role="radio" aria-checked={min === m} onClick={() => setMin(m)} className={cn('tnum h-9 min-w-[3rem] rounded-full px-2.5 text-[calc(12.5px*var(--dt))] font-medium', min === m ? 'bg-fg text-bg' : 'bg-bg text-muted')}>
            {m} min
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Intensität">
        {(Object.keys(INTENSITY) as Activity['intensity'][]).map((k) => (
          <button key={k} role="radio" aria-checked={intensity === k} onClick={() => setIntensity(k)} className={cn('h-9 rounded-xl text-[calc(12.5px*var(--dt))] font-medium', intensity === k ? 'bg-fg text-bg' : 'bg-bg text-muted')}>
            {INTENSITY[k].label}
          </button>
        ))}
      </div>
      <Button
        variant="secondary"
        onClick={() => {
          s.addActivity({ date, type, minutes: min, intensity });
          toast(`${name(type)} ${min} min eingetragen`);
        }}
        data-testid="cardio-add"
      >
        {name(type)} {min} min eintragen
      </Button>
    </div>
  );
}
