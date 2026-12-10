import { useEffect, useMemo, useState } from 'react';
import { Hourglass } from 'lucide-react';
import { useStore } from '../lib/store';
import { useToast } from '../lib/hooks';
import type { AppData, Session } from '../lib/types';
import { planTrim } from '../engine/trim';
import { cn, fmtMin } from '../lib/utils';
import { Button, Chip, Sheet } from './ui';
import { ExtraTimeSuggest } from './DoneSheet';

/** „Zeit anpassen“ jederzeit im Training: weniger Zeit → kürzen (mit Vorschau), mehr Zeit → passende Zusatzübungen */
export function TimeLeftButton({ session, onAdded }: { session: Session; onAdded?: (uid: string) => void }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [open, setOpen] = useState(false);
  const [min, setMin] = useState(20);
  const [mode, setMode] = useState<'less' | 'more'>('less');
  const trim = useMemo(() => (open && mode === 'less' ? planTrim(s as unknown as AppData, session, min) : null), [open, mode, min, session, s.sessions, s.exercises]); // eslint-disable-line react-hooks/exhaustive-deps
  const openSets = session.exercises.reduce((a, e) => a + (e.skipped ? 0 : e.sets.filter((x) => !x.done).length), 0);
  // Hick: statt 6 fester Zeiten 2 passende Vorschläge aus der geplanten Restzeit (~40 % / ~70 %), weitere über „andere“
  const restMin = useMemo(() => (open && openSets ? planTrim(s as unknown as AppData, session, 999).estMin : 0), [open, openSets, session]); // eslint-disable-line react-hooks/exhaustive-deps
  const smart = [...new Set([0.4, 0.7].map((f) => Math.max(10, Math.round((restMin * f) / 5) * 5)))].filter((m) => m < restMin);
  const [allTimes, setAllTimes] = useState(false);
  useEffect(() => {
    if (open && smart.length && !allTimes && !smart.includes(min)) setMin(smart[smart.length - 1]);
  }, [open, smart.join(','), allTimes]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!openSets && !onAdded) return null;
  return (
    <>
      <button onClick={() => setOpen(true)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line/10 px-3 text-[calc(12.5px*var(--dt))] font-medium text-muted hover:text-fg">
        <Hourglass size={13} /> Zeit anpassen: weniger oder mehr
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={mode === 'less' ? 'Wie viel Zeit hast du noch?' : 'Wie viel mehr Zeit hast du?'}
        footer={
          mode === 'less' &&
          trim && (
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              disabled={!trim.dropped}
              onClick={() => {
                s.trimSession(session.id, Object.fromEntries(trim.items.map((i) => [i.uid, i.keep])));
                toast(`Angepasst: ${trim.dropped} Sätze ausgelassen – die nächsten Einheiten rechnen mit der erledigten Arbeit`);
                setOpen(false);
              }}
            >
              {trim.dropped ? `Übernehmen (${trim.dropped} ${trim.dropped === 1 ? 'Satz' : 'Sätze'} weniger)` : 'Passt – alles schaffbar'}
            </Button>
          )
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-1 rounded-full bg-raised p-1" role="radiogroup" aria-label="Zeit">
            {(
              [
                ['less', 'Weniger Zeit'],
                ['more', 'Mehr Zeit'],
              ] as const
            ).map(([m, l]) => (
              <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={cn('h-9 rounded-full text-[calc(13px*var(--dt))] font-medium', mode === m ? 'bg-fg text-bg' : 'text-muted')}>
                {l}
              </button>
            ))}
          </div>
          {mode === 'more' ? (
            <ExtraTimeSuggest
              open={open}
              session={session}
              onAdded={(uid) => {
                setOpen(false);
                onAdded?.(uid);
              }}
            />
          ) : (
          <>
          {!openSets && <p className="text-[calc(13px*var(--dt))] text-muted">Alle Sätze sind erledigt – mit „Mehr Zeit“ kannst du passende Übungen ergänzen.</p>}
          {openSets > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" data-testid="time-options">
              {(allTimes || !smart.length ? [10, 15, 20, 30, 45, 60] : smart).map((m) => (
                <Chip key={m} active={min === m} onClick={() => setMin(m)} className="h-9">
                  noch {fmtMin(m)}
                </Chip>
              ))}
              {!allTimes && smart.length > 0 && (
                <button onClick={() => setAllTimes(true)} className="h-9 px-2 text-[calc(12.5px*var(--dt))] font-medium text-muted">
                  andere …
                </button>
              )}
              {restMin > 0 && <span className="w-full text-[calc(11.5px*var(--dt))] text-muted">Geplant sind noch ~{fmtMin(restMin)}.</span>}
            </div>
          )}
          {trim && (
            <>
              <p className="text-[calc(13px*var(--dt))] text-muted">
                Vorschau für {fmtMin(min)}: ~{fmtMin(trim.estMin)} mit Pausen, Gerätewechseln und – bei einseitigen Übungen – beiden Seiten. Zuerst bleibt je eine Übung für Grundbewegungen, die sonst diese Woche ganz
                ausfallen würden (letzte 7 Tage + nächster sicherer Termin); danach zählt, was nach deinen Prioritäten, dem offenen Wochenvolumen und dem heute schon Erledigten am meisten bringt.
              </p>
              {trim.warnings.length > 0 && (
                <div className="flex flex-col gap-1.5 rounded-xl bg-rec-orange/10 px-3 py-2.5 text-[calc(12.5px*var(--dt))]">
                  <div className="font-medium">Versorgungslücke</div>
                  {trim.warnings.map((w) => (
                    <div key={w} className="text-muted">
                      {w}
                    </div>
                  ))}
                </div>
              )}
              <ul className="flex flex-col gap-1.5">
                {trim.items.map((i) => (
                  <li key={i.uid} className={cn('rounded-xl px-3 py-2.5 text-[calc(13px*var(--dt))]', i.keep === i.open ? 'bg-raised' : i.keep === 0 ? 'bg-rec-orange/10' : 'bg-accent/10')}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-medium">{i.name}</span>
                      <span className="tnum shrink-0 text-[calc(12.5px*var(--dt))]">
                        {i.keep === i.open ? `${i.open} ${i.open === 1 ? 'Satz' : 'Sätze'}` : i.keep === 0 ? `entfällt (${i.open})` : `${i.open} → ${i.keep} Sätze`}
                      </span>
                    </div>
                    {i.note && <div className="mt-0.5 text-[calc(12px*var(--dt))] text-muted">{i.note}</div>}
                  </li>
                ))}
              </ul>
              <p className="text-[calc(11.5px*var(--dt))] text-muted">Wegfallende Sätze werden als „ausgelassen“ dokumentiert (Rückgängig an der Übung möglich). Die nächsten Trainings werden anhand der tatsächlich erledigten Belastung neu berechnet; komplett entfallene Übungen werden bevorzugt nachgeholt.</p>
            </>
          )}
          </>
          )}
        </div>
      </Sheet>
    </>
  );
}
