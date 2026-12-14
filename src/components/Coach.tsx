import { useEffect, useState } from 'react';
import { CalendarCheck2, CalendarPlus, Clock, HelpCircle, Repeat2, Sun, Sunrise, Info, ChevronDown, Sparkles } from 'lucide-react';
import { quick, useStore } from '../lib/store';
import { useToast } from '../lib/hooks';
import { addDays, cn, dateKey, endOfWeek, fmtNum, relDayLabel, weekdayOf, WEEKDAYS_SHORT, fmtMin, minutesFor, chosenMinutes } from '../lib/utils';
import { Badge, Button, Chip, Sheet } from './ui';
import { recommendMinutes, type Plan, type PlannedExercise, type PlannedSession } from '../engine/planner';
import { MUSCLE, MUSCLE_IDS } from '../lib/muscles';
import type { AppData, CheckIn, Joint, MuscleId } from '../lib/types';
import { JOINT_GROUPS, JOINT_LABEL } from '../engine/joints';
import { readinessScore } from '../engine/readiness';
import { ExerciseIcon } from './ExerciseAnimation';
import { ExerciseInfoSheet } from './ExerciseInfo';

export function QuickAvailability({ compact }: { compact?: boolean }) {
  const toast = useToast((s) => s.show);
  const opts = useStore((s) => s.planOptions);
  const availability = useStore((s) => s.availability);
  const today = dateKey();
  const tMin = opts.todayMinutes?.date === today ? opts.todayMinutes.minutes : null;
  const sunday = endOfWeek(today);
  const items: { key: string; label: string; icon: typeof Sun; active: boolean; run: () => void; msg: string }[] = [
    { key: 'today', label: 'Heute habe ich Zeit', icon: Sun, active: availability[today] === 'yes', run: quick.today, msg: 'Heute als Trainingstag markiert' },
    {
      key: 'tomorrow',
      label: 'Morgen habe ich Zeit',
      icon: Sunrise,
      active: availability[addDays(today, 1)] === 'yes',
      run: quick.tomorrow,
      msg: 'Morgen als Trainingstag markiert',
    },
    {
      key: 'sunday',
      label: weekdayOf(today) === 0 ? 'Sonntag (heute)' : 'Sonntag habe ich Zeit',
      icon: CalendarPlus,
      active: availability[sunday] === 'yes',
      run: quick.sunday,
      msg: 'Sonntag als Trainingstag markiert',
    },
    {
      key: 'once',
      label: 'Diese Woche nur 1×',
      icon: CalendarCheck2,
      active: !!opts.weekCap,
      run: () => (opts.weekCap ? quick.clearWeekCap() : quick.onlyOnceThisWeek()),
      msg: opts.weekCap ? 'Wochenlimit entfernt' : 'Nur eine Einheit bis Sonntag – Plan wird Ganzkörper',
    },
    { key: 'two', label: '2 Tage hintereinander', icon: Repeat2, active: false, run: quick.twoInARow, msg: 'Zwei aufeinanderfolgende Tage markiert' },
    {
      key: 'unknown',
      label: 'Weiß nicht, wann wieder',
      icon: HelpCircle,
      active: opts.uncertain,
      run: quick.toggleUncertain,
      msg: opts.uncertain ? 'Unsicherheitsmodus aus' : 'Heute möglichst viele Muskelgruppen abdecken',
    },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className={cn('flex gap-2', compact ? 'scroll-x -mx-1 px-1' : 'flex-wrap')}>
        {items.map((i) => (
          <Chip
            key={i.key}
            active={i.active}
            onClick={() => {
              i.run();
              toast(i.msg);
            }}
          >
            <i.icon size={15} />
            {i.label}
          </Chip>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Clock size={15} className="shrink-0 text-muted" />
        <span className="shrink-0 text-[calc(13px*var(--dt))] text-muted">Zeit heute</span>
        <div className="scroll-x flex gap-1.5">
          {useStore.getState().settings.autoMinutes === true && (
            <Chip
              className="h-8 px-3"
              active={tMin == null}
              onClick={() => {
                quick.minutesToday(null);
                toast('Heute: empfohlene Dauer – Plan wird angepasst');
              }}
            >
              <Sparkles size={13} /> Empfohlen
            </Chip>
          )}
          {[30, 45, 60, 75, 90, 120].map((m) => (
            <Chip
              key={m}
              className="h-8 px-3"
              active={tMin === m}
              onClick={() => {
                quick.minutesToday(tMin === m ? null : m);
                toast(tMin === m ? 'Standarddauer' : `Heute ${fmtMin(m)} – Plan wird angepasst`);
              }}
            >
              {fmtMin(m)}
            </Chip>
          ))}
        </div>
      </div>
    </div>
  );
}

export function WeekStrip({ plan, onDay }: { plan: Plan; onDay?: (d: string) => void }) {
  const availability = useStore((s) => s.availability);
  const prefs = useStore((s) => s.settings.preferredDays);
  const sessions = useStore((s) => s.sessions);
  const today = dateKey();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {days.map((d) => {
        const a = availability[d] ?? (prefs.includes(weekdayOf(d)) ? 'maybe' : 'no');
        const planned = plan.sessions.find((s) => s.date === d);
        const done = sessions.some((s) => s.date === d && s.status === 'done');
        return (
          <button
            key={d}
            onClick={() => onDay?.(d)}
            className={cn(
              'flex flex-col items-center gap-1 rounded-2xl border py-2 transition',
              d === today ? 'border-line/20 bg-raised' : 'border-line/[0.06]',
              a === 'no' && 'opacity-45',
            )}
          >
            <span className="text-[calc(11px*var(--dt))] font-medium text-muted">{WEEKDAYS_SHORT[weekdayOf(d)]}</span>
            <span className="tnum text-[calc(15px*var(--dt))] font-semibold">{Number(d.slice(8))}</span>
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                done ? 'bg-rec-green' : planned ? (planned.tentative ? 'border border-accent bg-transparent' : 'bg-accent') : a === 'yes' ? 'bg-fg/40' : 'bg-transparent',
              )}
            />
          </button>
        );
      })}
    </div>
  );
}

export function SessionPreview({ s, onStart, startLabel = 'Training starten', showReasons = true }: { s: PlannedSession; onStart?: () => void; startLabel?: string; showReasons?: boolean }) {
  const exercises = useStore((st) => st.exercises);
  const exMap = new Map(exercises.map((e) => [e.id, e]));
  const [open, setOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState<string | null>(null);
  const [info, setInfo] = useState<PlannedExercise | null>(null);
  const focus = s.decisions.filter((d) => d.sets >= 1).sort((a, b) => b.sets - a.sets);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5">
        {focus.map((d) => (
          <Badge key={d.muscle} tone={d.status === 'focus' ? 'accent' : 'default'}>
            {MUSCLE[d.muscle].short} <span className="tnum opacity-70">{fmtNum(d.sets)}</span>
          </Badge>
        ))}
      </div>
      {s.decisions.some((d) => d.status === 'skipped' && d.reason) && (
        <div className="rounded-xl bg-raised px-3 py-2 text-[calc(12px*var(--dt))]">
          <div className="mb-0.5 font-medium">{s.date === dateKey() ? 'Heute' : 'Diesmal'} nicht dabei</div>
          <ul className="flex flex-col gap-0.5 text-muted">
            {/* gleiche Begründungen zusammenfassen („Quads, Beinbeuger, Bauch: …“) */}
            {Object.entries(
              s.decisions
                .filter((d) => d.status === 'skipped' && d.reason)
                .reduce<Record<string, string[]>>((acc, d) => ((acc[d.reason] ??= []).push(MUSCLE[d.muscle].short), acc), {}),
            )
              .slice(0, 5)
              .map(([reason, ms]) => (
                <li key={reason}>
                  <span className="text-fg/80">{ms.join(', ')}:</span> {reason}
                </li>
              ))}
          </ul>
        </div>
      )}
      <ol className="flex flex-col divide-y divide-line/[0.06]">
        {s.exercises.map((p, i) => {
          const ex = exMap.get(p.exerciseId);
          if (!ex) return null;
          return (
            <li key={p.exerciseId} className="py-1">
              <div className="flex w-full items-center gap-3 py-1.5">
              <button className="relative shrink-0 rounded-xl transition active:scale-95" onClick={() => setInfo(p)} aria-label={`${ex.name}: Erklärung und Ziel`}>
                <ExerciseIcon id={ex.id} pattern={ex.pattern} muscles={ex.muscles} size={44} />
                <span className="tnum absolute -left-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-bg text-[calc(11px*var(--dt))] font-semibold text-muted ring-1 ring-line/10">{i + 1}</span>
              </button>
              <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setInfo(p)} aria-label={`${ex.name}: Erklärung und Ziel öffnen`}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 truncate text-[calc(14px*var(--dt))] font-medium">
                  {ex.name}
                  {p.superset && <Badge tone="accent">Supersatz {p.superset}</Badge>}
                </div>
                <div className="tnum text-[calc(12px*var(--dt))] text-muted">
                  {p.sets} × {p.repMin}–{p.repMax} · RIR {p.targetRir}
                  {p.recWeight != null && ` · ${fmtNum(p.recWeight)} kg`}
                  {p.advice.type === 'increase' && <span className="ml-1 text-rec-green">↑</span>}
                  {p.advice.type === 'deload' && <span className="ml-1 text-rec-orange">↓</span>}
                </div>
              </div>
              <span className="tnum shrink-0 text-[calc(12px*var(--dt))] text-muted" title="Geschätzte Dauer inkl. Pausen und Gerät einstellen">~{fmtMin(Math.max(1, Math.round(p.minutes)))}</span>
              </button>
              <button onClick={() => setWhyOpen(whyOpen === p.exerciseId ? null : p.exerciseId)} aria-expanded={whyOpen === p.exerciseId} aria-label={`Warum ${ex.name}?`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full">
                <Info size={16} className={whyOpen === p.exerciseId ? 'text-accent' : 'text-muted'} />
              </button>
              </div>
              {whyOpen === p.exerciseId && (
                <div className="mb-1 ml-[56px] rounded-xl bg-raised px-3 py-2 text-[calc(12.5px*var(--dt))] leading-relaxed">
                  <span className="font-semibold">Warum? </span>
                  {p.why}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {info && exMap.get(info.exerciseId) && <ExerciseInfoSheet ex={exMap.get(info.exerciseId)!} plan={info} onClose={() => setInfo(null)} />}
      {showReasons && (
        <div>
          <button className="flex items-center gap-1.5 text-[calc(13px*var(--dt))] font-medium text-muted hover:text-fg" onClick={() => setOpen(!open)}>
            <Info size={14} /> Alle Details zur Auswahl
            <ChevronDown size={14} className={cn('transition', open && 'rotate-180')} />
          </button>
          {open && <PlanReasons s={s} />}
        </div>
      )}
      {onStart && (
        <Button variant="primary" size="lg" className="w-full" onClick={onStart}>
          {startLabel}
        </Button>
      )}
    </div>
  );
}

export function PlanReasons({ s }: { s: PlannedSession }) {
  const exercises = useStore((st) => st.exercises);
  const exMap = new Map(exercises.map((e) => [e.id, e]));
  return (
    <div className="mt-3 flex flex-col gap-4 text-[calc(13px*var(--dt))]">
      {s.reasons.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {s.reasons.map((r, i) => (
            <li key={i} className="text-fg/90">
              {r}
            </li>
          ))}
        </ul>
      )}
      <div>
        <div className="label mb-2">Muskelgruppen</div>
        <ul className="flex flex-col gap-1.5">
          {s.decisions.map((d) => (
            <li key={d.muscle} className="flex gap-2">
              <span className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', d.status === 'skipped' ? 'bg-rec-gray' : d.status === 'focus' ? 'bg-accent' : 'bg-fg/60')} />
              <span>
                <span className="font-medium">{MUSCLE[d.muscle].label}:</span> <span className="text-muted">{d.reason}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <div className="label mb-2">Übungen</div>
        <ul className="flex flex-col gap-2">
          {s.exercises.map((p) => (
            <li key={p.exerciseId}>
              <div className="font-medium">{exMap.get(p.exerciseId)?.name}</div>
              <div className="text-fg/85">{p.why}</div>
              <div className="text-muted">{p.reason}</div>
              <div className="text-muted">{p.advice.text}</div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const SORE_GROUPS: { label: string; muscles: MuscleId[] }[] = [
  { label: 'Bizeps', muscles: ['biceps'] },
  { label: 'Trizeps', muscles: ['triceps'] },
  { label: 'Schultern', muscles: ['sideDelts', 'frontDelts', 'rearDelts'] },
  { label: 'Brust', muscles: ['chest'] },
  { label: 'Rücken', muscles: ['lats', 'upperBack'] },
  { label: 'Quadrizeps', muscles: ['quads'] },
  { label: 'Beinbeuger/Gesäß', muscles: ['hamstrings', 'glutes'] },
  { label: 'Waden', muscles: ['calves'] },
  { label: 'Bauch', muscles: ['abs'] },
];

export function CheckInSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const today = dateKey();
  const existing = useStore((s) => s.checkIns[today]);
  const save = useStore((s) => s.saveCheckIn);
  const toast = useToast((s) => s.show);
  const [c, setC] = useState<CheckIn>(existing ?? { sleepHours: 7.5, sleepQuality: 3, energy: 3, stress: 2, soreness: {}, pain: [] });
  const scale = (key: 'sleepQuality' | 'energy' | 'stress', label: string, lo: string, hi: string) => (
    <div>
      <div className="mb-2 flex justify-between text-[calc(13px*var(--dt))]">
        <span className="font-medium">{label}</span>
        <span className="text-muted">
          {lo} → {hi}
        </span>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((v) => (
          <button
            key={v}
            onClick={() => setC({ ...c, [key]: v })}
            className={cn('h-10 rounded-xl text-[calc(14px*var(--dt))] font-medium transition', c[key] === v ? 'bg-fg text-bg' : 'bg-raised text-muted')}
          >
            {v}
          </button>
        ))}
      </div>
    </div>
  );
  const score = readinessScore(c);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Täglicher Check-in"
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="tnum text-[calc(13px*var(--dt))] text-muted">Bereitschaft (Schätzung): {score}/100</span>
          <Button
            variant="primary"
            onClick={() => {
              save(today, c);
              toast('Check-in gespeichert – Plan aktualisiert');
              onClose();
            }}
          >
            Speichern
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <div>
          <div className="mb-2 flex justify-between text-[calc(13px*var(--dt))]">
            <span className="font-medium">Schlaf letzte Nacht</span>
            <span className="tnum text-fg">{fmtNum(c.sleepHours)} h</span>
          </div>
          <input
            id="ci-sleep"
            type="range"
            min={3}
            max={11}
            step={0.25}
            value={c.sleepHours}
            onChange={(e) => setC({ ...c, sleepHours: +e.target.value })}
            className="w-full accent-[rgb(var(--accent))]"
          />
        </div>
        {scale('sleepQuality', 'Schlafqualität', 'schlecht', 'sehr gut')}
        {scale('energy', 'Energie', 'erschöpft', 'voller Energie')}
        {scale('stress', 'Stress', 'entspannt', 'sehr hoch')}
        <div>
          <div className="mb-2 text-[calc(13px*var(--dt))] font-medium">Muskelkater</div>
          <div className="flex flex-col gap-2">
            {SORE_GROUPS.map((g) => {
              const v = c.soreness[g.muscles[0]] ?? 0;
              return (
                <div key={g.label} className="flex items-center justify-between gap-3">
                  <span className="text-[calc(13px*var(--dt))] text-muted">{g.label}</span>
                  <div className="flex gap-1">
                    {['–', 'leicht', 'mittel', 'stark'].map((l, i) => (
                      <button
                        key={l}
                        onClick={() => {
                          const so = { ...c.soreness };
                          g.muscles.forEach((m) => (so[m] = i));
                          setC({ ...c, soreness: so });
                        }}
                        className={cn(
                          'h-8 rounded-lg px-2.5 text-[calc(12px*var(--dt))] font-medium transition',
                          v === i ? (i === 0 ? 'bg-fg text-bg' : i === 1 ? 'bg-rec-yellow/25 text-rec-yellow' : i === 2 ? 'bg-rec-orange/25 text-rec-orange' : 'bg-rec-red/25 text-rec-red') : 'bg-raised text-muted',
                        )}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div>
          <div className="mb-1 text-[calc(13px*var(--dt))] font-medium">Beschwerden (optional)</div>
          <p className="mb-2 text-[calc(12px*var(--dt))] text-muted">
            Zwickt etwas? Übungen, die diesen Bereich stark belasten, werden heute durch schonendere Alternativen ersetzt oder ausgelassen. Tipp auf „Beine“ o. Ä. wählt die ganze Gruppe.
          </p>
          <div className="flex flex-col gap-2.5">
            {JOINT_GROUPS.map((g) => {
              const pain = c.pain ?? [];
              const all = g.items.every((j) => pain.includes(j));
              const some = g.items.some((j) => pain.includes(j));
              return (
                <div key={g.label}>
                  <button
                    onClick={() => setC({ ...c, pain: all ? pain.filter((x) => !g.items.includes(x)) : [...new Set([...pain, ...g.items])] })}
                    aria-pressed={all}
                    className={cn('mb-1.5 flex items-center gap-1.5 text-[calc(11.5px*var(--dt))] font-semibold uppercase tracking-wider', some ? 'text-rec-red' : 'text-muted')}
                  >
                    {g.label}
                    <span className="font-medium normal-case tracking-normal opacity-70">· {all ? 'alle abwählen' : 'alle'}</span>
                  </button>
                  <div className="flex flex-wrap gap-1.5">
                    {g.items.map((j) => {
                      const on = pain.includes(j);
                      return (
                        <button
                          key={j}
                          aria-pressed={on}
                          onClick={() => setC({ ...c, pain: on ? pain.filter((x) => x !== j) : [...pain, j] })}
                          className={cn('h-9 rounded-full px-3.5 text-[calc(13px*var(--dt))] font-medium transition', on ? 'bg-rec-red/20 text-rec-red ring-1 ring-rec-red/40' : 'bg-raised text-muted')}
                        >
                          {JOINT_LABEL[j]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[calc(11.5px*var(--dt))] text-muted">Bei starken oder anhaltenden Schmerzen bitte ärztlich abklären lassen – die App ersetzt keine Diagnose.</p>
        </div>
        <p className="text-[calc(12px*var(--dt))] text-muted">
          Alles ist optional: Ohne Check-in plant die App etwas vorsichtiger (größere Unsicherheit). Muskelkater erhöht die geschätzte Ermüdung des Muskels. Er ist allerdings nur ein grober Indikator für Regeneration – kein Muskelkater heißt nicht automatisch
          „vollständig erholt“.
        </p>
      </div>
    </Sheet>
  );
}

export const ALL_MUSCLES = MUSCLE_IDS;
export { relDayLabel };

/**
 * Empfohlene Dauer für einen Tag – im Hintergrund berechnet (mehrere Planläufe) und gemerkt, damit die Oberfläche
 * nicht hängt. Neu berechnet, wenn sich Trainings, Einstellungen, Profil oder andere Tagesplanungen ändern.
 */
const recCache = new Map<string, ReturnType<typeof recommendMinutes>>();
function useRecommendedMinutes(date: string, enabled: boolean) {
  const s = useStore();
  const po = s.planOptions;
  const key = [
    date,
    dateKey(),
    s.sessions.length,
    s.sessions.reduce((a, x) => Math.max(a, x.endedAt ?? x.startedAt), 0),
    JSON.stringify(s.settings),
    JSON.stringify(s.profile),
    JSON.stringify(s.availability),
    JSON.stringify({ ...po, dayMinutes: Object.fromEntries(Object.entries(po.dayMinutes ?? {}).filter(([d]) => d !== date)), todayMinutes: po.todayMinutes?.date === date ? null : po.todayMinutes }),
    JSON.stringify(s.checkIns[dateKey()] ?? null),
  ].join('|');
  const [rec, setRec] = useState(() => recCache.get(key) ?? null);
  useEffect(() => {
    if (!enabled) return;
    if (recCache.has(key)) return setRec(recCache.get(key) ?? null);
    setRec(null);
    const t = setTimeout(() => {
      const r = recommendMinutes(useStore.getState() as unknown as AppData, date);
      recCache.set(key, r);
      setRec(r);
    }, 120);
    return () => clearTimeout(t);
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return rec;
}

/** Trainingsdauer für einen bestimmten Tag einstellen – der Plan rechnet sofort neu (auch die Folgetage) */
export function DayDuration({ date, plan, dark }: { date: string; plan?: PlannedSession | null; dark?: boolean }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [open, setOpen] = useState(false);
  const chosen = chosenMinutes(s, date);
  const auto = s.settings.autoMinutes === true;
  // „Empfohlen“ = keine feste Vorgabe für diesen Tag und automatische Dauer aktiv
  const isRec = auto && chosen == null;
  const def = s.settings.defaultMinutes;
  const cur = minutesFor(s, date);
  const training = !!plan && !plan.rest;
  // kompakte Variante nur berechnen, wenn die Auswahl offen ist (mehrere Planläufe)
  // Empfehlung berechnen, wenn sie gebraucht wird: Auswahl offen oder eine andere Zeit gewählt (dann steht sie im Knopf)
  const rec = useRecommendedMinutes(date, training && (open || !isRec));
  const opts = [45, 60, 75, 90, 105, 120, 150];
  const pick = (m: number | null, why: string) => {
    quick.dayMinutes(date, m);
    toast(`${relDayLabel(date).split(',')[0]}: ${why} – Plan neu berechnet`);
    setOpen(false);
  };
  const pickRecommended = () => {
    if (auto) pick(null, 'empfohlene Dauer');
    else if (rec) pick(rec.full, `empfohlene Dauer ${fmtMin(rec.full)}`);
  };
  const est = training ? plan!.estMinutes : null;
  return (
    <div className="flex flex-col gap-2">
      <button
        onClick={() => setOpen(!open)}
        className={cn(
          'tnum inline-flex w-fit items-center gap-1.5 px-3 text-left text-[calc(12.5px*var(--dt))] font-medium backdrop-blur transition active:scale-95',
          isRec || !training ? 'h-8 rounded-full' : 'min-h-8 rounded-2xl py-1.5',
          isRec ? (dark ? 'bg-fg/10 text-fg/90' : 'bg-fg/[0.07] text-fg/90') : 'bg-accent/20 text-fg ring-1 ring-accent/40',
        )}
        aria-expanded={open}
        data-testid="day-duration"
      >
        {isRec && training ? (
          <>
            <Sparkles size={14} className="text-accent" />
            <span className="font-semibold text-accent">Empfohlen</span>
            <span>· ~{fmtMin(est ?? cur)}</span>
          </>
        ) : training && est != null ? (
          // gewählte Zeit: oben die tatsächliche Trainingsdauer, darunter gewählt vs. empfohlen
          <span className="flex flex-col items-start leading-tight">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Clock size={14} /> ~{fmtMin(est)} Training
            </span>
            <span className="mt-0.5 text-[calc(11.5px*var(--dt))] font-normal text-muted">
              {chosen != null ? `${fmtMin(chosen)} gewählt` : `Standard ${fmtMin(def)}`}
              {chosen != null && chosen - est >= 15 ? ' – mehr braucht der Plan nicht' : chosen != null && rec && chosen < rec.full ? ' – gekürzt' : ''}
            </span>
            <span className="mt-0.5 inline-flex items-center gap-1 text-[calc(11.5px*var(--dt))] font-normal text-muted">
              <Sparkles size={11} className="text-accent" /> Empfohlen {rec ? fmtMin(rec.full) : '…'}
            </span>
          </span>
        ) : (
          <>
            <Clock size={14} /> {chosen != null ? `${fmtMin(chosen)} gewählt` : `Standard ${fmtMin(def)}`}
          </>
        )}
        <ChevronDown size={13} className={cn('shrink-0 text-muted transition', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="flex animate-unfold flex-col gap-2.5 rounded-2xl bg-fg/[0.05] p-3" data-testid="duration-panel">
          <button onClick={() => setOpen(false)} className="flex items-center justify-between text-left text-[calc(12.5px*var(--dt))] text-muted">
            Wie viel Zeit hast du an diesem Tag?
            <ChevronDown size={14} className="rotate-180" />
          </button>
          {training && (
            <div className="flex flex-wrap gap-1.5">
              <Chip active={isRec || (!auto && rec != null && cur === rec.full)} onClick={pickRecommended} className="h-8">
                <Sparkles size={13} /> Empfohlen{isRec && est != null ? ` · ~${fmtMin(est)}` : rec ? ` · ${fmtMin(rec.full)}` : ''}
              </Chip>
              {rec && rec.core < rec.full && (
                <Chip active={chosen === rec.core} onClick={() => pick(rec.core, `kompakt ${fmtMin(rec.core)}`)} className="h-8">
                  Kompakt · {fmtMin(rec.core)}
                </Chip>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            {opts.map((m) => (
              <Chip key={m} active={chosen === m} onClick={() => pick(m, fmtMin(m))} className="h-8">
                {fmtMin(m)}
              </Chip>
            ))}
          </div>
          <p className="text-[calc(11.5px*var(--dt))] leading-relaxed text-muted" data-testid="duration-hint">
            {isRec
              ? `Empfohlen = so lange, bis alles Sinnvolle für diesen Tag drin ist${rec ? ` (${rec.fullSets} Sätze)` : ''}; mehr Zeit brächte keine zusätzlichen sinnvollen Sätze.${rec && rec.core < rec.full ? ` Weniger Zeit? Kompakt ${fmtMin(rec.core)} behält ${rec.coreSets} Sätze – das Wichtigste, der Rest wird nachgeholt.` : ''}`
              : chosen != null && est != null && chosen - est >= 15
                ? `Der Plan ist nach ~${fmtMin(est)} fertig: Die passenden Muskeln haben ihr Pensum für diesen Tag, andere sind laut Schätzung noch in Erholung.`
                : 'Kürzer: weniger Sätze, priorisiert nach dem, was am meisten bringt. Fehlendes Wochenvolumen holen die nächsten Einheiten automatisch nach.'}
          </p>
        </div>
      )}
    </div>
  );
}
