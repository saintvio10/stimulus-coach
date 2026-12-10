import { useState } from 'react';
import { CalendarPlus, Check, Plane, Trash2, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { useToast } from '../lib/hooks';
import type { Activity, Trip, TripGear } from '../lib/types';
import { ACTIVITY_TYPES, INTENSITY, activityLabel } from '../engine/activities';
import { TRIP_GEAR, pendingConfirm, tripRange } from '../engine/trips';
import { addDays, cn, dateKey, fmtMin, fmtShortDay, relDayLabel } from '../lib/utils';
import { Button, Field, Input, Sheet } from './ui';
import { ActivitySheet } from './Extras';

/** Reise anlegen/bearbeiten: Zeitraum + Trainingsmöglichkeit. Verfügbarkeit bleibt wie eingetragen. */
export function TripSheet({ open, onClose, trip, from: initialFrom }: { open: boolean; onClose: () => void; trip?: Trip; from?: string }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const today = dateKey();
  const [name, setName] = useState(trip?.name ?? '');
  const [from, setFrom] = useState(trip?.from ?? initialFrom ?? addDays(today, 7));
  const [to, setTo] = useState(trip?.to ?? addDays(initialFrom ?? addDays(today, 7), 6));
  const [gear, setGear] = useState<TripGear>(trip?.gear ?? 'dumbbells');
  const save = () => {
    if (!from || !to) return toast('Bitte Zeitraum angeben');
    s.saveTrip({ id: trip?.id, name: name.trim() || 'Reise', from, to, gear });
    toast(`${name.trim() || 'Reise'} gespeichert – Plan angepasst`);
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={trip ? 'Reise bearbeiten' : 'Reise planen'}
      footer={
        <div className="flex gap-2">
          {trip && (
            <Button
              variant="ghost"
              onClick={() => {
                s.removeTrip(trip.id);
                toast('Reise entfernt');
                onClose();
              }}
              aria-label="Reise löschen"
            >
              <Trash2 size={16} />
            </Button>
          )}
          <Button variant="primary" size="lg" className="flex-1" onClick={save}>
            Speichern
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4" data-testid="trip-sheet">
        <Field label="Name">
          <Input id="trip-name" placeholder="z. B. Mallorca, Dienstreise" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Von">
            <Input id="trip-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Bis">
            <Input id="trip-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <div>
          <div className="mb-1.5 text-[calc(12px*var(--dt))] font-medium text-muted">Dort kann ich trainieren …</div>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(TRIP_GEAR) as TripGear[]).map((k) => (
              <button
                key={k}
                onClick={() => setGear(k)}
                data-gear={k}
                className={cn('flex flex-col items-start gap-0.5 rounded-2xl border px-3 py-2.5 text-left transition', gear === k ? 'border-accent/60 bg-accent/15' : 'border-line/10 bg-raised')}
              >
                <span className="text-[calc(14px*var(--dt))] font-semibold">
                  {TRIP_GEAR[k].emoji} {TRIP_GEAR[k].label}
                </span>
                <span className="text-[calc(11.5px*var(--dt))] leading-snug text-muted">{TRIP_GEAR[k].hint}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="text-[calc(12px*var(--dt))] text-muted">
          Ob du an einem Tag Zeit hast, trägst du wie gewohnt im Kalender ein – die Reise legt nur fest, welche Übungen dort geplant werden. Ein einzelner Tag „ohne Gym“ geht der Reise vor.
        </p>
      </div>
    </Sheet>
  );
}

/** Dauer & Intensität einer Aktivität eintragen/korrigieren (z. B. nach dem Skitag) */
export function ActivityEdit({ a, onDone }: { a: Activity; onDone?: () => void }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [min, setMin] = useState<number | null>(a.minutes ?? null);
  const [custom, setCustom] = useState(a.minutes && a.minutes % 60 ? String(a.minutes) : '');
  const [int, setInt] = useState<Activity['intensity']>(a.intensity);
  const save = () => {
    const c = Number(custom.replace(',', '.'));
    const minutes = custom.trim() && c > 0 ? Math.round(c) : min ?? undefined;
    s.updateActivity(a.id, { minutes, intensity: int });
    toast(minutes ? `${ACTIVITY_TYPES[a.type as keyof typeof ACTIVITY_TYPES]?.label ?? 'Aktivität'}: ${fmtMin(minutes)} gespeichert – Erholung aktualisiert` : 'Gespeichert');
    onDone?.();
  };
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-bg/60 p-3" data-testid="activity-edit">
      <div className="text-[calc(12px*var(--dt))] font-medium text-muted">Wie lange?</div>
      <div className="flex flex-wrap gap-1.5">
        {[1, 2, 3, 4, 5, 6, 7].map((h) => (
          <button
            key={h}
            onClick={() => {
              setMin(h * 60);
              setCustom('');
            }}
            className={cn('h-8 rounded-full px-3 text-[calc(13px*var(--dt))] font-medium', min === h * 60 && !custom ? 'bg-fg text-bg' : 'bg-raised text-muted')}
          >
            {h} h
          </button>
        ))}
        <input
          inputMode="numeric"
          placeholder="min"
          aria-label="Dauer in Minuten"
          value={custom}
          onChange={(e) => setCustom(e.target.value.replace(/[^0-9]/g, ''))}
          className="h-8 w-16 rounded-full border border-line/10 bg-raised px-2 text-center text-[calc(13px*var(--dt))]"
        />
      </div>
      <div className="text-[calc(12px*var(--dt))] font-medium text-muted">Wie anstrengend?</div>
      <div className="grid grid-cols-3 gap-1.5">
        {(Object.keys(INTENSITY) as Activity['intensity'][]).map((k) => (
          <button key={k} onClick={() => setInt(k)} className={cn('h-8 rounded-xl text-[calc(13px*var(--dt))] font-semibold', int === k ? 'bg-fg text-bg' : 'bg-raised text-muted')}>
            {INTENSITY[k].label}
          </button>
        ))}
      </div>
      <Button variant="primary" size="sm" onClick={save}>
        Speichern
      </Button>
    </div>
  );
}

/** „Hat stattgefunden?“ – geplante Termine nach ihrem Tag bestätigen; erst dann zählen sie als absolviert */
export function ConfirmPlanned({ className }: { className?: string }) {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const list = pendingConfirm(s);
  const [editId, setEditId] = useState<string | null>(null);
  if (!list.length) return null;
  return (
    <section className={cn('card flex flex-col gap-2 p-4', className)} data-testid="confirm-planned">
      <div className="text-[calc(14px*var(--dt))] font-semibold">Geplante Termine bestätigen</div>
      {list.map((a) => (
        <div key={a.id} className="flex flex-col gap-2 rounded-2xl bg-raised px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 text-[calc(13px*var(--dt))]">
            <span className="text-muted">{relDayLabel(a.date).split(',')[0]}: </span>
            {activityLabel(a)} <span className="text-muted">– hat stattgefunden?</span>
          </span>
          <button
            onClick={() => setEditId(editId === a.id ? null : a.id)}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-rec-green text-black"
            aria-label="Ja, hat stattgefunden"
          >
            <Check size={15} strokeWidth={3} />
          </button>
          <button
            onClick={() => {
              s.confirmActivity(a.id, false);
              toast('Entfernt – fand nicht statt');
            }}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-fg/[0.08] text-muted"
            aria-label="Nein, fand nicht statt"
          >
            <X size={15} />
          </button>
        </div>
        {editId === a.id && (
          <>
            <ActivityEdit a={a} onDone={() => setEditId(null)} />
            <button
              onClick={() => {
                s.confirmActivity(a.id, true);
                setEditId(null);
                toast('Bestätigt – mit angenommener Dauer');
              }}
              className="text-[calc(12px*var(--dt))] font-medium text-muted"
            >
              Dauer weiß ich nicht – nur bestätigen
            </button>
          </>
        )}
        </div>
      ))}
    </section>
  );
}

/** Übersicht im Kalender: kommende Reisen und geplante Sporttermine, mit schnellem Anlegen */
export function UpcomingPlans({ hideEmpty, bare }: { hideEmpty?: boolean; bare?: boolean } = {}) {
  const s = useStore();
  const today = dateKey();
  const [tripOpen, setTripOpen] = useState<Trip | 'new' | null>(null);
  const [actOpen, setActOpen] = useState(false);
  const trips = (s.trips ?? []).filter((t) => t.to >= today);
  // aufeinanderfolgende gleiche Termine (z. B. Skifahren Do + Fr) als eine Zeile
  const planned = (s.activities ?? []).filter((a) => a.planned && a.date > today).sort((a, b) => (a.date < b.date ? -1 : 1));
  const groups: (typeof planned)[] = [];
  for (const a of planned) {
    const g = groups[groups.length - 1];
    const last = g?.[g.length - 1];
    if (last && last.type === a.type && addDays(last.date, 1) === a.date) g.push(a);
    else groups.push([a]);
  }
  if (hideEmpty && !trips.length && !planned.length) return null;
  return (
    <section className={cn('flex flex-col gap-3', !bare && 'card p-4')} data-testid="upcoming-plans">
      {!bare && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[calc(15px*var(--dt))] font-semibold">Reisen & Sporttermine</span>
        </div>
      )}
      {!trips.length && !planned.length && <p className="text-[calc(12.5px*var(--dt))] text-muted">Plane voraus: Unterwegs passt der Plan die Übungen an, vor einem Skitag werden die Beine geschont.</p>}
      {trips.map((t) => (
        <button key={t.id} onClick={() => setTripOpen(t)} className="flex items-center gap-3 rounded-2xl bg-raised px-3 py-2.5 text-left">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sky-400/15 text-sky-500">
            <Plane size={16} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[calc(14px*var(--dt))] font-semibold">{t.name}</span>
            <span className="block text-[calc(12px*var(--dt))] text-muted">
              {tripRange(t)} · {TRIP_GEAR[t.gear].emoji} {TRIP_GEAR[t.gear].label}
            </span>
          </span>
        </button>
      ))}
      {groups.map((g) => {
        const a = g[0];
        const when = g.length > 1 ? `${fmtShortDay(a.date)} – ${fmtShortDay(g[g.length - 1].date)}` : fmtShortDay(a.date);
        return (
          <div key={a.id} className="flex items-center gap-3 rounded-2xl border border-dashed border-line/20 px-3 py-2" data-testid="planned-activity">
            <span className="min-w-0 flex-1 text-[calc(13px*var(--dt))]">
              <span className="text-muted">{when}: </span>
              {activityLabel(a)}
              {g.length > 1 ? ' pro Tag' : ''} <span className="text-muted">· {INTENSITY[a.intensity].label} · vorgemerkt</span>
            </span>
            <button aria-label="Termin löschen" onClick={() => g.forEach((x) => s.removeActivity(x.id))} className="grid h-7 w-7 place-items-center rounded-full text-muted hover:text-fg">
              <Trash2 size={13} />
            </button>
          </div>
        );
      })}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" size="sm" onClick={() => setTripOpen('new')}>
          <Plane size={14} /> Reise
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setActOpen(true)}>
          <CalendarPlus size={14} /> Sporttermin
        </Button>
      </div>
      {tripOpen && <TripSheet open onClose={() => setTripOpen(null)} trip={tripOpen === 'new' ? undefined : tripOpen} />}
      <ActivitySheet open={actOpen} onClose={() => setActOpen(false)} date={addDays(today, 1)} />
    </section>
  );
}
