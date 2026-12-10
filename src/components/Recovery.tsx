import { useEffect, useState } from 'react';
import { History, RotateCcw, Trash2 } from 'lucide-react';
import { listSnapshots, restoreSnapshot, useStore } from '../lib/store';
import { useCompletion, useRouter, useToast } from '../lib/hooks';
import { detectPRs } from '../engine/stats';
import { dateKey, fmtDate, relDayLabel, WEEKDAYS_LONG, weekdayOf } from '../lib/utils';
import { Button, Card, SectionTitle } from './ui';
import type { Session } from '../lib/types';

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
        <div className="text-[16px] font-semibold">Training von {day === 'Gestern' ? 'gestern' : `${WEEKDAYS_LONG[weekdayOf(active.date)]}, ${fmtDate(active.date)}`} ist noch offen</div>
        <p className="mt-0.5 text-[13px] text-muted">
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
          <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold">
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
                      <div className="truncate text-[14px]">{t.session.title}</div>
                      <div className="tnum text-[12px] text-muted">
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
            <p className="text-[12.5px] text-muted">Leer. Gelöschte oder verworfene Trainings landen hier und lassen sich 30 Tage lang zurückholen.</p>
          )}
        </div>
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold">
            <History size={14} /> Wiederherstellungspunkte
          </div>
          <p className="mb-2 text-[12px] text-muted">Die App sichert einmal pro Tag automatisch den Stand (letzte 7 Tage). Wiederherstellen führt zusammen: Fehlendes kommt zurück, Aktuelles bleibt.</p>
          {snaps == null ? (
            <p className="text-[12.5px] text-muted">Lädt …</p>
          ) : snaps.length ? (
            <ul className="flex flex-col divide-y divide-line/[0.06]">
              {snaps.map((x) => (
                <li key={x.day} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px]">{relDayLabel(x.day)}, {fmtDate(x.day)}</div>
                    <div className="tnum text-[12px] text-muted">{x.sessions} Trainings · Stand {x.at ? new Date(x.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '–'} Uhr</div>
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
            <p className="text-[12.5px] text-muted">Noch keine – der erste entsteht heute automatisch.</p>
          )}
        </div>
      </div>
    </Card>
  );
}
