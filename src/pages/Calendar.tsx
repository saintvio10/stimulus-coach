import { useState } from 'react';
import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { useCompletion, usePlan, useToast } from '../lib/hooks';
import { Badge, Button, Card, PageHeader, SectionTitle, Sheet, Switch } from '../components/ui';
import { DayDuration, SessionPreview } from '../components/Coach';
import type { Availability, Session } from '../lib/types';
import { MONTHS, WEEKDAYS_LONG, addDays, cn, dateKey, fmtNum, parseKey, relDayLabel, weekdayOf } from '../lib/utils';
import { sessionSets, sessionVolume } from '../engine/stats';
import { ExerciseIcon } from '../components/ExerciseAnimation';
import { ActivitySheet } from '../components/Extras';
import { ActivityEdit, ConfirmPlanned, TripSheet, UpcomingPlans } from '../components/Plans';
import { TRIP_GEAR, tripOn, tripRange } from '../engine/trips';
import { withUndo } from '../lib/undo';
import { BackfillSheet } from '../components/Recovery';
import { ACTIVITY_TYPES, INTENSITY, activityLabel } from '../engine/activities';

export default function CalendarPage() {
  const s = useStore();
  const plan = usePlan();
  const today = dateKey();
  // Wochen untereinander statt Monaten: ab der aktuellen Woche 5 Wochen (über den Monatswechsel hinweg),
  // „Frühere Wochen“ / „Weitere Wochen“ erweitern
  const [past, setPast] = useState(0);
  const [ahead, setAhead] = useState(4);
  const [day, setDay] = useState<string | null>(null);
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
  const weeks = Array.from({ length: past + 1 + ahead }, (_, i) => addDays(monday, (i - past) * 7));
  const away = new Set(s.awayDays ?? []);

  const cell = (d: string) => {
    const explicit = s.availability[d];
    // laufendes Training zählt wie im Planer schon als Trainingstag
    const running = s.sessions.some((x) => x.date === d && x.status === 'active');
    const done = running || s.sessions.some((x) => x.date === d && x.status === 'done');
    const planned = plan.sessions.find((x) => x.date === d && !x.rest);
    const rest = plan.restDays?.find((r) => r.date === d);
    const past = d < today;
    // gleiche Farben wie die Wochenleiste auf der Startseite
    const look = done ? 'done' : past ? 'past' : rest && explicit !== 'no' ? 'rest' : explicit === 'yes' ? (away.has(d) ? 'away' : 'yes') : explicit === 'maybe' ? 'maybe' : explicit === 'no' ? 'no' : 'open';
    const firstOfMonth = d.slice(8) === '01';
    const trip = tripOn(s, d);
    const act = (s.activities ?? []).find((a) => a.date === d);
    return (
      <button
        key={d}
        onClick={() => setDay(d)}
        aria-label={`${relDayLabel(d)}: ${running ? 'Training läuft' : LOOK_LABEL[look]}${planned && !running ? ' · Training geplant' : ''}${trip ? ` · Reise ${trip.name}` : ''}${act ? ` · ${act.planned ? 'geplant: ' : ''}${ACTIVITY_TYPES[act.type as keyof typeof ACTIVITY_TYPES]?.label ?? act.type}` : ''}`}
        className={cn(
          'relative flex aspect-square flex-col items-center justify-center gap-0.5 rounded-xl border text-[calc(14px*var(--dt))] font-medium transition active:scale-95',
          look === 'done'
            ? 'border-rec-green/50 bg-rec-green/[0.16] text-fg'
            : look === 'yes'
              ? 'border-rec-green/40 bg-rec-green/[0.08] text-fg'
              : look === 'away'
                ? 'border-sky-400/45 bg-sky-400/[0.09] text-fg'
                : look === 'maybe'
                  ? 'border-rec-yellow/40 bg-rec-yellow/[0.07] text-fg'
                  : look === 'no'
                    ? 'border-rec-red/35 bg-rec-red/[0.07] text-muted'
                    : look === 'rest'
                      ? 'border-rest-strong/45 bg-[linear-gradient(180deg,rgb(var(--rest-strong)/0.18),rgb(var(--rest-strong)/0.04))] text-fg'
                      : look === 'past'
                        ? 'border-transparent text-muted'
                        : 'border-line/[0.06] bg-surface text-muted',
          d === today && 'ring-2 ring-fg/30',
        )}
      >
        {firstOfMonth && <span className="absolute left-1 top-0.5 text-[calc(11px*var(--dt))] font-semibold uppercase text-accent">{MONTHS[parseKey(d).getMonth()].slice(0, 3)}</span>}
        {trip && <span className="absolute right-0.5 top-0 text-[calc(11px*var(--dt))] leading-none" title={`Reise: ${trip.name}`} aria-hidden>✈︎</span>}
        {act && (
          <span className={cn('absolute bottom-0 right-0.5 text-[calc(11px*var(--dt))] leading-none', act.planned && 'opacity-70')} aria-hidden>
            {ACTIVITY_TYPES[act.type as keyof typeof ACTIVITY_TYPES]?.emoji ?? '✨'}
          </span>
        )}
        <span className="tnum">{Number(d.slice(8))}</span>
        <span className="flex h-1.5 items-center gap-0.5">
          {done ? (
            <span className="h-1.5 w-1.5 rounded-full bg-rec-green" />
          ) : planned ? (
            <span className={cn('h-1.5 w-1.5 rounded-full', planned.tentative ? 'border border-accent' : 'bg-accent')} />
          ) : look === 'rest' ? (
            <span className="text-[calc(11px*var(--dt))] leading-none text-rest">☾</span>
          ) : null}
        </span>
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Kalender" sub="Verfügbarkeit & Plan" />
      <Card className="flex flex-col gap-4">
        <div className="grid grid-cols-7 gap-1 text-center text-[calc(11px*var(--dt))] font-medium text-muted">
          {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((w) => (
            <div key={w}>{w}</div>
          ))}
        </div>
        <button onClick={() => setPast(past + 4)} className="-mt-1 self-center rounded-full bg-raised px-3.5 py-1.5 text-[calc(12.5px*var(--dt))] font-medium text-muted hover:text-fg">
          ↑ Frühere Wochen
        </button>
        <div className="flex flex-col gap-1">
          {weeks.map((w) => {
            const days = Array.from({ length: 7 }, (_, i) => addDays(w, i));
            const monthStart = days.find((x) => x.slice(8) === '01');
            return (
              <div key={w} className="flex flex-col gap-1">
                {(w === weeks[0] || monthStart) && (
                  <div className="px-0.5 pt-1 text-[calc(13px*var(--dt))] font-semibold">
                    {MONTHS[parseKey(monthStart ?? w).getMonth()]} {parseKey(monthStart ?? w).getFullYear()}
                  </div>
                )}
                <div className="grid grid-cols-7 gap-1">{days.map(cell)}</div>
              </div>
            );
          })}
        </div>
        <button onClick={() => setAhead(ahead + 4)} className="self-center rounded-full bg-raised px-3.5 py-1.5 text-[calc(12.5px*var(--dt))] font-medium text-muted hover:text-fg">
          Weitere Wochen ↓
        </button>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-[calc(11px*var(--dt))] text-muted">
          <Legend className="border border-rec-green/60 bg-rec-green/20">Zeit</Legend>
          <Legend className="border border-sky-400/60 bg-sky-400/20">Ohne Gym</Legend>
          <Legend className="border border-rec-yellow/60 bg-rec-yellow/20">Vielleicht</Legend>
          <Legend className="border border-rec-red/50 bg-rec-red/15">Keine Zeit</Legend>
          <Legend className="border border-rest-strong/60 bg-rest-strong/25">Ruhetag</Legend>
          <Legend className="bg-rec-green">Trainiert</Legend>
          <Legend className="bg-accent">Training geplant</Legend>
          <Legend className="border border-accent">Vorläufig</Legend>
        </div>
      </Card>
      <ConfirmPlanned />
      <UpcomingPlans />

      <Card>
        <SectionTitle>Plan der nächsten Tage</SectionTitle>
        <div className="mb-3 rounded-xl bg-raised px-3 py-2.5 text-[calc(13px*var(--dt))]">
          <span className="font-medium">{plan.strategy.label}:</span> <span className="text-muted">{plan.strategy.reason}</span>
        </div>
        {plan.notes.map((n) => (
          <p key={n} className="mb-2 text-[calc(12px*var(--dt))] text-muted">
            {n}
          </p>
        ))}
        <ul className="flex flex-col divide-y divide-line/[0.06]">
          {plan.sessions.map((p) => (
            <li key={p.date}>
              <button className="flex w-full items-center justify-between gap-3 py-3 text-left" onClick={() => setDay(p.date)}>
                <div>
                  <div className="text-[calc(14px*var(--dt))] font-medium">{p.label}</div>
                  <div className="text-[calc(12px*var(--dt))] text-muted">
                    {relDayLabel(p.date)} · ca. {p.estMinutes} min{p.tentative ? ' · vorläufig' : ''}
                  </div>
                </div>
                <ChevronRight size={16} className="text-muted" />
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[calc(12px*var(--dt))] text-muted">
          Verpasste Tage werden nicht „nachgeholt“, sondern der Plan wird aus deiner tatsächlichen Historie rollierend neu berechnet.
        </p>
      </Card>

      <DaySheet day={day} onClose={() => setDay(null)} />
    </div>
  );
}

const LOOK_LABEL: Record<string, string> = { done: 'trainiert', yes: 'Zeit', away: 'Zeit ohne Gym', maybe: 'vielleicht', no: 'keine Zeit', rest: 'Ruhetag', past: 'vergangen', open: 'offen' };

function Legend({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn('h-2.5 w-2.5 rounded-full', className)} />
      {children}
    </span>
  );
}

function DaySheet({ day, onClose }: { day: string | null; onClose: () => void }) {
  const s = useStore();
  const plan = usePlan();
  const toast = useToast((t) => t.show);
  const [act, setAct] = useState(false);
  const [tripEdit, setTripEdit] = useState(false);
  const [editAct, setEditAct] = useState<string | null>(null);
  const [backfill, setBackfill] = useState(false);
  if (!day) return null;
  const tripHere = tripOn(s, day);
  const acts = (s.activities ?? []).filter((a) => a.date === day);
  const today = dateKey();
  const sessions = s.sessions.filter((x) => x.date === day && x.status === 'done');
  const planned = plan.sessions.find((x) => x.date === day);
  const cur = s.availability[day];
  const exName = (id: string) => s.exercises.find((e) => e.id === id)?.name ?? id;
  const set = (a: Availability | null, msg: string) => {
    s.setAvailability(day, a);
    toast(msg);
  };
  return (
    <Sheet open={!!day} onClose={onClose} title={`${WEEKDAYS_LONG[parseKey(day).getDay()]}, ${parseKey(day).getDate()}. ${MONTHS[parseKey(day).getMonth()]}`}>
      <div className="flex flex-col gap-5">
        {day >= today && (
          <div>
            <div className="label mb-2">Verfügbarkeit</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  ['yes', 'Habe Zeit'],
                  ['maybe', 'Vielleicht'],
                  ['no', 'Keine Zeit'],
                ] as const
              ).map(([a, l]) => (
                <Button key={a} variant={cur === a ? 'primary' : 'secondary'} size="sm" onClick={() => set(a, `${relDayLabel(day)}: ${l}`)}>
                  {l}
                </Button>
              ))}
              <Button variant="ghost" size="sm" onClick={() => set(null, 'Zurückgesetzt')}>
                Standard
              </Button>
            </div>
            <div className="mt-3 flex items-center justify-between rounded-xl bg-raised px-3 py-2.5">
              <div>
                <div className="text-[calc(13.5px*var(--dt))] font-medium">🏠 Ohne Gym (unterwegs)</div>
                <div className="text-[calc(11.5px*var(--dt))] text-muted">Plan nur mit Körpergewicht, Hantel & Flaschen</div>
              </div>
              <Switch
                id="cal-away"
                checked={(s.awayDays ?? []).includes(day)}
                onChange={(v) => {
                  s.setAway(day, v);
                  toast(v ? `${relDayLabel(day)}: ohne Gym` : `${relDayLabel(day)}: im Studio`);
                }}
                label="Ohne Gym"
              />
            </div>
          </div>
        )}
        {planned && (
          <div>
            <div className="label mb-2">
              Geplant: {planned.label} {planned.tentative && <Badge>vorläufig</Badge>}
            </div>
            <div className="mb-3">
              <DayDuration date={day} plan={planned} />
            </div>
            <SessionPreview s={planned} />
          </div>
        )}
        {sessions.map((x) => (
          <div key={x.id} className="rounded-2xl bg-raised p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[calc(15px*var(--dt))] font-semibold">{x.title}</div>
                <div className="tnum text-[calc(12px*var(--dt))] text-muted">
                  {x.endedAt ? `${Math.round((x.endedAt - x.startedAt) / 60000)} min · ` : ''}
                  {sessionSets(x)} Sätze · {fmtNum(sessionVolume(x) / 1000, 1)} t{x.demo ? ' · Beispiel' : ''}
                </div>
                <button className="mt-1 text-[calc(12.5px*var(--dt))] font-semibold text-accent" onClick={() => useCompletion.getState().open(x.id)}>
                  Zusammenfassung ansehen →
                </button>
              </div>
              <Button size="icon" variant="ghost" onClick={() => withUndo('Training gelöscht', ['sessions', 'deleted'], () => s.deleteSession(x.id))} aria-label="Training löschen">
                <Trash2 size={15} />
              </Button>
            </div>
            <ul className="mt-3 flex flex-col gap-1.5 text-[calc(13px*var(--dt))]">
              {x.exercises.map((e) => (
                <li key={e.uid} className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2">
                    <ExerciseIcon id={e.exerciseId} pattern={s.exercises.find((x) => x.id === e.exerciseId)?.pattern ?? 'curl'} size={30} />
                    <span className="truncate">{exName(e.exerciseId)}</span>
                  </span>
                  <span className="tnum shrink-0 text-muted">{e.skipped ? 'übersprungen' : e.sets.map((st) => `${fmtNum(st.weight)}×${st.reps}`).join(' · ')}</span>
                </li>
              ))}
            </ul>
            {x.prs && x.prs.length > 0 && <div className="mt-2 text-[calc(12px*var(--dt))] text-gold">{x.prs.join(' · ')}</div>}
          </div>
        ))}
        {!planned && !sessions.length && <p className="text-[calc(13px*var(--dt))] text-muted">Kein Training an diesem Tag.</p>}
        {day < today && (
          <Button variant="secondary" size="sm" className="self-start" onClick={() => setBackfill(true)} data-testid="backfill-open">
            <Plus size={14} /> Training nachtragen
          </Button>
        )}
        <BackfillSheet day={day} open={backfill} onClose={() => setBackfill(false)} />
        <div>
          <div className="label mb-2">{day > today ? 'Sporttermine (geplant)' : 'Aktivitäten'}</div>
          {acts.map((a) => (
            <div key={a.id} className="mb-1.5">
            <div className={cn('flex items-center gap-2 rounded-xl px-3 py-2 text-[calc(13px*var(--dt))]', a.planned ? 'border border-dashed border-line/20' : 'bg-raised')}>
              <button className="flex-1 text-left" onClick={() => setEditAct(editAct === a.id ? null : a.id)} aria-label="Dauer und Intensität bearbeiten">
                {activityLabel(a)} <span className="text-muted">· {INTENSITY[a.intensity].label}{a.planned ? ' · geplant' : ''}</span>
                <span className="block text-[calc(11px*var(--dt))] text-accent">{editAct === a.id ? 'Schließen' : 'Dauer ändern'}</span>
              </button>
              {a.planned && day <= today && (
                <button onClick={() => s.confirmActivity(a.id, true)} className="rounded-full bg-rec-green/15 px-2.5 py-1 text-[calc(12px*var(--dt))] font-semibold text-rec-green">
                  Fand statt
                </button>
              )}
              <button aria-label="Aktivität löschen" onClick={() => s.removeActivity(a.id)} className="text-muted hover:text-fg">
                <Trash2 size={14} />
              </button>
            </div>
            {editAct === a.id && (
              <div className="mt-1.5">
                <ActivityEdit a={a} onDone={() => setEditAct(null)} />
              </div>
            )}
            </div>
          ))}
          <Button variant="secondary" size="sm" onClick={() => setAct(true)}>
            {day > today ? '+ Sporttermin planen (Ski …)' : '+ Aktivität (Ski, Spazieren …)'}
          </Button>
        </div>
        <div>
          <div className="label mb-2">Reise</div>
          {tripHere ? (
            <button onClick={() => setTripEdit(true)} className="flex w-full items-center gap-3 rounded-xl bg-raised px-3 py-2.5 text-left text-[calc(13px*var(--dt))]" data-testid="day-trip">
              <span className="text-[calc(18px*var(--dt))]">✈︎</span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{tripHere.name}</span>
                <span className="block text-muted">
                  {tripRange(tripHere)} · {TRIP_GEAR[tripHere.gear].emoji} {TRIP_GEAR[tripHere.gear].label}
                </span>
              </span>
            </button>
          ) : (
            day >= today && (
              <Button variant="secondary" size="sm" onClick={() => setTripEdit(true)}>
                + Reise ab diesem Tag
              </Button>
            )
          )}
        </div>
      </div>
      <ActivitySheet key={day} open={act} onClose={() => setAct(false)} date={day} />
      {tripEdit && <TripSheet open onClose={() => setTripEdit(false)} trip={tripHere} from={day} />}
    </Sheet>
  );
}
