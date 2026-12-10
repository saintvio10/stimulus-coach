import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, History, RotateCcw, Trash2 } from 'lucide-react';
import { listSnapshots, restoreSnapshot, useStore } from '../lib/store';
import { useCompletion, useRouter, useToast } from '../lib/hooks';
import { detectPRs } from '../engine/stats';
import { dateKey, fmtDate, fmtNum, relDayLabel, WEEKDAYS_LONG, weekdayOf } from '../lib/utils';
import { Button, Card, SectionTitle, Sheet } from './ui';
import type { AppData, Session } from '../lib/types';
import { planToday } from '../engine/planner';
import { plannedFor, slimPlan, type PlanLogEntry } from '../engine/planHistory';

const doneSets = (s: Session) => s.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);

/**
 * Ein Training von einem früheren Tag ist noch offen (z. B. „Speichern & beenden“ vergessen):
 * direkt beim Öffnen fragen, statt es beim nächsten Trainingsstart stillschweigend abzuschließen.
 */
export function StaleSessionCard() {
  const s = useStore();
  const go = useRouter((r) => r.go);
  const toast = useToast((t) => t.show);
  const active = s.sessions.find((x) => x.status === 'active');
  if (!active || active.date >= dateKey()) return null;
  const n = doneSets(active);
  const day = relDayLabel(active.date);
  return (
    <Card className="flex flex-col gap-3 ring-1 ring-rec-yellow/40" data-testid="stale-session">
      <div>
        <div className="text-[calc(16px*var(--dt))] font-semibold">Training von {day === 'Gestern' ? 'gestern' : `${WEEKDAYS_LONG[weekdayOf(active.date)]}, ${fmtDate(active.date)}`} ist noch offen</div>
        <p className="mt-0.5 text-[calc(13px*var(--dt))] text-muted">
          {active.title} · {n} {n === 1 ? 'Satz' : 'Sätze'} abgehakt. {n ? 'Speichern übernimmt alle abgehakten Sätze mit dem Datum des Trainings.' : 'Noch kein Satz abgehakt – erst im Training abhaken, dann speichern.'}
        </p>
      </div>
      <div className="flex gap-2">
        {n > 0 && (
          <Button
            variant="primary"
            className="flex-1"
            onClick={() => {
              const prs = detectPRs(active, s.sessions, s.exercises);
              s.finishSession(active.id, prs);
              s.stopTimer();
              toast('Training gespeichert');
              useCompletion.getState().open(active.id, prs);
            }}
          >
            Speichern
          </Button>
        )}
        <Button variant="secondary" className="flex-1" onClick={() => go('training')}>
          Ansehen
        </Button>
      </div>
    </Card>
  );
}

/** Papierkorb + tägliche Wiederherstellungspunkte (Profil → Erweitert) */
export function RecoveryCard() {
  const s = useStore();
  const toast = useToast((t) => t.show);
  const [snaps, setSnaps] = useState<{ day: string; sessions: number; at: number }[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    void listSnapshots().then(setSnaps);
  }, []);
  const trash = (s.trash ?? []).filter((t) => Date.now() - t.at < 30 * 86_400_000);
  const active = s.sessions.some((x) => x.status === 'active');
  return (
    <Card data-testid="recovery-card">
      <SectionTitle>Daten wiederherstellen</SectionTitle>
      <div className="flex flex-col gap-4">
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[calc(13px*var(--dt))] font-semibold">
            <Trash2 size={14} /> Papierkorb (30 Tage)
          </div>
          {trash.length ? (
            <ul className="flex flex-col divide-y divide-line/[0.06]">
              {trash.map((t) => {
                const n = doneSets(t.session);
                const blocked = !n && active;
                return (
                  <li key={t.session.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[calc(14px*var(--dt))]">{t.session.title}</div>
                      <div className="tnum text-[calc(12px*var(--dt))] text-muted">
                        {fmtDate(t.session.date)} · {n ? `${n} Sätze` : 'nichts abgehakt'} · entfernt {fmtDate(dateKey(t.at))}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={blocked}
                      title={blocked ? 'Erst das laufende Training beenden' : undefined}
                      onClick={() => {
                        s.restoreFromTrash(t.session.id);
                        toast(n ? 'Training wiederhergestellt' : 'Training wieder geöffnet – Sätze abhaken und speichern');
                      }}
                    >
                      <RotateCcw size={13} /> Zurück
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-[calc(12.5px*var(--dt))] text-muted">Leer. Gelöschte oder verworfene Trainings landen hier und lassen sich 30 Tage lang zurückholen.</p>
          )}
        </div>
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[calc(13px*var(--dt))] font-semibold">
            <History size={14} /> Wiederherstellungspunkte
          </div>
          <p className="mb-2 text-[calc(12px*var(--dt))] text-muted">Die App sichert einmal pro Tag automatisch den Stand (letzte 7 Tage). Wiederherstellen führt zusammen: Fehlendes kommt zurück, Aktuelles bleibt.</p>
          {snaps == null ? (
            <p className="text-[calc(12.5px*var(--dt))] text-muted">Lädt …</p>
          ) : snaps.length ? (
            <ul className="flex flex-col divide-y divide-line/[0.06]">
              {snaps.map((x) => (
                <li key={x.day} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[calc(14px*var(--dt))]">{relDayLabel(x.day)}, {fmtDate(x.day)}</div>
                    <div className="tnum text-[calc(12px*var(--dt))] text-muted">{x.sessions} Trainings · Stand {x.at ? new Date(x.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '–'} Uhr</div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!!busy || !!s.demoMode}
                    onClick={async () => {
                      setBusy(x.day);
                      try {
                        const g = await restoreSnapshot(x.day);
                        toast(g > 0 ? `${g} ${g === 1 ? 'Training' : 'Trainings'} zurückgeholt` : 'Zusammengeführt – es fehlte nichts');
                      } catch (e) {
                        toast((e as Error).message);
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    <RotateCcw size={13} /> {busy === x.day ? '…' : 'Zusammenführen'}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[calc(12.5px*var(--dt))] text-muted">Noch keine – der erste entsteht heute automatisch.</p>
          )}
        </div>
      </div>
    </Card>
  );
}

/**
 * Training für einen vergangenen Tag nachtragen (z. B. weil es nicht gespeichert wurde): Vorlage wählen – ein früheres
 * Training mit denselben Übungen und Werten, der heutige Plan oder leer –, dann wie gewohnt abhaken und speichern.
 */
export function BackfillSheet({ day, open, onClose }: { day: string; open: boolean; onClose: () => void }) {
  const s = useStore();
  const go = useRouter((r) => r.go);
  const toast = useToast((t) => t.show);
  const data = s as unknown as AppData;
  const exName = (id: string) => s.exercises.find((e) => e.id === id)?.name ?? id;
  // Was war an dem Tag geplant? Gespeicherter Tagesplan, sonst aus deinen Daten neu berechnet
  const planned = useMemo(() => (open ? plannedFor(data, day) : null), [open, day, s.sessions, s.planLog]); // eslint-disable-line react-hooks/exhaustive-deps
  const recent = s.sessions
    .filter((x) => x.status === 'done' && !x.demo && x.date !== day && x.exercises.some((e) => e.sets.some((y) => y.done)))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, 6);
  const today = open ? planToday(data) : null;
  const start = (from: { session?: Session; plan?: PlanLogEntry | null }) => {
    const id = s.backfillSession(day, from);
    if (!id) return toast('Erst das laufende Training beenden');
    onClose();
    go('training');
    toast(`Nachtragen für ${WEEKDAYS_LONG[weekdayOf(day)]}, ${fmtDate(day)} – Sätze anpassen, abhaken, dann „Beenden“`);
  };
  return (
    <Sheet open={open} onClose={onClose} title={`Training nachtragen · ${WEEKDAYS_LONG[weekdayOf(day)]}, ${fmtDate(day)}`}>
      <div className="flex flex-col gap-4" data-testid="backfill-sheet">
        {planned ? (
          <div className="rounded-2xl bg-raised p-3.5 ring-1 ring-accent/30" data-testid="backfill-planned">
            <div className="label">An diesem Tag geplant</div>
            <div className="mt-0.5 text-[calc(17px*var(--dt))] font-semibold">{planned.plan.label}</div>
            <ul className="mt-2 flex flex-col gap-1 text-[calc(13px*var(--dt))]">
              {planned.plan.exercises.map((e) => (
                <li key={e.exerciseId} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">{exName(e.exerciseId)}</span>
                  <span className="tnum shrink-0 text-muted">
                    {e.sets} × {e.recWeight != null ? `${fmtNum(e.recWeight)} kg · ` : ''}
                    {e.repTarget} Wdh.
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[calc(11.5px*var(--dt))] leading-snug text-muted">
              {planned.source === 'saved'
                ? 'So stand der Plan an diesem Tag in der App.'
                : 'Aus deinen Daten bis zum Vortag neu berechnet – so hätte die App den Plan an dem Morgen erstellt. Kleine Abweichungen sind möglich, wenn du danach Einstellungen geändert hast.'}
            </p>
            <Button variant="primary" className="mt-3 w-full" onClick={() => start({ plan: planned.plan })}>
              So nachtragen
            </Button>
          </div>
        ) : (
          <p className="text-[calc(13px*var(--dt))] text-muted">Für diesen Tag lässt sich kein Plan mehr ermitteln – wähle eine Vorlage.</p>
        )}
        {recent.length > 0 && (
          <div>
            <div className="label mb-1.5">Oder wie ein früheres Training</div>
            <ul className="flex flex-col gap-1.5">
              {recent.map((x) => (
                <li key={x.id}>
                  <button onClick={() => start({ session: x })} className="flex w-full items-center gap-3 rounded-2xl bg-raised px-3.5 py-3 text-left active:scale-[0.99]">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[calc(14.5px*var(--dt))] font-medium">{x.title}</div>
                      <div className="tnum text-[calc(12px*var(--dt))] text-muted">
                        {WEEKDAYS_LONG[weekdayOf(x.date)]}, {fmtDate(x.date)} · {x.exercises.filter((e) => !e.skipped).length} Übungen · {doneSets(x)} Sätze
                      </div>
                    </div>
                    <ChevronRight size={16} className="shrink-0 text-muted" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          {today && (
            <Button variant="secondary" onClick={() => start({ plan: slimPlan(today) })}>
              Heutiger Plan
            </Button>
          )}
          <Button variant="ghost" onClick={() => start({})}>
            Leer starten
          </Button>
        </div>
        <p className="text-[calc(12px*var(--dt))] text-muted">Werte lassen sich im Training anpassen. Danach Sätze abhaken und „Beenden“ → „Speichern“ – das Training zählt für diesen Tag.</p>
      </div>
    </Sheet>
  );
}
