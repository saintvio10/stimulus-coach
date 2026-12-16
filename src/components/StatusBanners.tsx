import { useEffect, useState } from 'react';
import { AlertTriangle, FlaskConical } from 'lucide-react';
import { dropStash, readStash, useStore } from '../lib/store';
import { exitDemo } from '../lib/demoMode';
import { useSaveStatus } from '../lib/saveStatus';
import { backupNow } from '../lib/backup';
import { continueHere } from '../lib/tabLock';
import { syncPending } from '../lib/sync';
import { dateKey } from '../lib/utils';

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} min` : m < 48 * 60 ? `vor ${Math.round(m / 60)} h` : `vor ${Math.round(m / 1440)} Tagen`;
};

/**
 * Speicher- und Abgleichszustand als eine ruhige Zeile (Profil → Synchronisation bzw. Daten). Lokal gespeichert und
 * Cloud-Abgleich werden getrennt genannt – „lokal gespeichert“ heißt nie „synchronisiert“.
 */
export function StorageStatusLine({ syncConfigured }: { syncConfigured: boolean }) {
  const st = useSaveStatus();
  const updatedAt = useStore((s) => s.updatedAt);
  const local = st.error ? 'Speichern fehlgeschlagen' : st.degraded ? `Lokal gespeichert, eingeschränkt: ${st.degraded.reason}` : 'Lokal gespeichert';
  const pending = syncConfigured && syncPending();
  void updatedAt;
  const cloud = !syncConfigured
    ? 'Cloud: nicht eingerichtet'
    : st.sync.state === 'syncing'
      ? 'Cloud: wird abgeglichen …'
      : st.sync.state === 'offline'
        ? 'Cloud: offline – lokal gespeichert, Abgleich folgt'
        : st.sync.state === 'auth'
          ? 'Cloud: Anmeldung abgelaufen – bitte neu anmelden'
          : st.sync.state === 'error'
            ? `Cloud: Abgleich fehlgeschlagen${st.sync.error ? ` (${st.sync.error})` : ''}`
            : pending
              ? `Cloud: Änderungen noch nicht abgeglichen${st.sync.lastOk ? ` · zuletzt ${ago(st.sync.lastOk)}` : ''}`
              : st.sync.lastOk
                ? `Cloud: synchronisiert ${ago(st.sync.lastOk)}`
                : 'Cloud: noch nicht abgeglichen';
  const bad = !!st.error || st.sync.state === 'error' || st.sync.state === 'auth';
  return (
    <p data-testid="storage-status" className={`text-[calc(12.5px*var(--dt))] leading-snug ${bad ? 'text-rec-red' : 'text-muted'}`}>
      {local} · {cloud}
    </p>
  );
}

/** App in einem anderen Tab/Fenster geöffnet: diese Instanz speichert nicht mehr – deutlich sichtbar, Eingaben gesperrt */
export function ReadOnlyOverlay() {
  const ro = useSaveStatus((s) => s.readOnly);
  if (!ro) return null;
  return (
    <div data-testid="read-only" role="alertdialog" aria-modal="true" aria-labelledby="ro-title" className="fixed inset-0 z-[200] grid place-items-center bg-bg/80 p-6 backdrop-blur-md">
      <div className="max-w-sm rounded-3xl bg-raised p-5 text-center shadow-xl ring-1 ring-line/10">
        <h2 id="ro-title" className="text-[calc(17px*var(--dt))] font-semibold">
          In einem anderen Tab geöffnet
        </h2>
        <p className="mt-2 text-[calc(13.5px*var(--dt))] leading-snug text-muted">
          Stimulus ist in einem anderen Tab oder Fenster geöffnet und speichert dort. Damit nichts überschrieben wird, speichert diese Ansicht nicht mehr.
        </p>
        <button onClick={continueHere} className="mt-4 h-11 w-full rounded-full bg-fg text-[calc(14px*var(--dt))] font-semibold text-bg">
          Hier weiterarbeiten
        </button>
      </div>
    </div>
  );
}

/** Dauerhaft sichtbar, solange Beispieldaten aktiv sind – mit direktem Ausstieg */
export function DemoBanner() {
  const demo = useStore((s) => !!s.demoMode);
  const [busy, setBusy] = useState(false);
  if (!demo) return null;
  return (
    <div data-testid="demo-banner" className="mb-3 flex items-center gap-2.5 rounded-2xl bg-accent/15 px-3.5 py-2.5 text-[calc(12.5px*var(--dt))] ring-1 ring-accent/30">
      <FlaskConical size={16} className="shrink-0 text-accent" />
      <span className="min-w-0 flex-1 leading-snug">
        <b className="font-semibold">Beispieldaten</b> – alle Zahlen sind fiktiv. Deine echten Daten sind gesichert; Einträge hier werden beim Beenden verworfen.
      </span>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await exitDemo().finally(() => setBusy(false));
        }}
        className="shrink-0 rounded-full bg-accent px-3 py-1.5 text-[calc(12px*var(--dt))] font-semibold text-on-accent disabled:opacity-50"
      >
        Beenden
      </button>
    </div>
  );
}

/** Speichern fehlgeschlagen: sichtbar statt still – mit Sicherung als Ausweg */
export function SaveErrorBanner() {
  const st = useSaveStatus();
  if (st.recovered && !st.error)
    return (
      <div data-testid="recovered" className="mb-3 flex items-start gap-2.5 rounded-2xl bg-rec-green/15 px-3.5 py-2.5 text-[calc(12.5px*var(--dt))] ring-1 ring-rec-green/40">
        <span className="min-w-0 flex-1 leading-snug">
          <b className="font-semibold">Wiederhergestellt:</b>{' '}
          {[st.recovered.sessions && `${st.recovered.sessions} ${st.recovered.sessions === 1 ? 'Training' : 'Trainings'}`, st.recovered.food && `${st.recovered.food} Essenseinträge`].filter(Boolean).join(' und ')} aus einer Sicherungskopie, die zuvor nicht in der Hauptspeicherung angekommen
          {st.recovered.sessions + st.recovered.food === 1 ? ' ist' : ' sind'}.
        </span>
        <button onClick={() => useSaveStatus.setState({ recovered: null })} className="shrink-0 rounded-full bg-rec-green px-3 py-1.5 text-[calc(12px*var(--dt))] font-semibold text-black">
          OK
        </button>
      </div>
    );
  if (st.damaged)
    return (
      <div data-testid="damaged" role="alert" className="mb-3 flex items-start gap-2.5 rounded-2xl bg-rec-red/15 px-3.5 py-2.5 text-[calc(12.5px*var(--dt))] ring-1 ring-rec-red/40">
        <span className="min-w-0 flex-1 leading-snug">
          <b className="font-semibold">Gespeicherte Daten waren teilweise beschädigt</b> ({st.damaged.entries} {st.damaged.entries === 1 ? 'Eintrag' : 'Einträge'} nicht lesbar).{' '}
          {st.damaged.fromSnapshot ? 'Alles Lesbare ist geladen und aus dem letzten Wiederherstellungspunkt ergänzt.' : 'Alles Lesbare ist geladen; kein Wiederherstellungspunkt vorhanden.'} Mit Cloud-Abgleich kommen fehlende Einträge vom Server zurück.
        </span>
        <button onClick={() => useSaveStatus.setState({ damaged: null })} className="shrink-0 rounded-full bg-rec-red px-3 py-1.5 text-[calc(12px*var(--dt))] font-semibold text-white">
          OK
        </button>
      </div>
    );
  if (st.loadFailed)
    return (
      <div data-testid="load-failed" role="alert" className="mb-3 rounded-2xl bg-rec-red/15 px-3.5 py-2.5 text-[calc(12.5px*var(--dt))] leading-snug ring-1 ring-rec-red/40">
        <b className="font-semibold">Deine Daten konnten gerade nicht geladen werden.</b> Bitte die App ganz schließen und neu öffnen. Bis dahin speichert die App nichts, damit nichts überschrieben wird – deine Daten sind nicht gelöscht.
      </div>
    );
  if (!st.error) return <QuietWarnings />;
  const since = st.lastOk ? new Date(st.lastOk).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : null;
  return (
    <div data-testid="save-error" role="alert" className="mb-3 flex items-start gap-2.5 rounded-2xl bg-rec-red/15 px-3.5 py-2.5 text-[calc(12.5px*var(--dt))] ring-1 ring-rec-red/40">
      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rec-red" />
      <span className="min-w-0 flex-1 leading-snug">
        <b className="font-semibold">Speichern fehlgeschlagen.</b> Änderungen{since ? ` seit ${since} Uhr` : ''} liegen nur im Arbeitsspeicher und gehen beim Schließen verloren (Speicher voll oder vom Browser blockiert). Bitte jetzt sichern.
      </span>
      <button onClick={() => void backupNow()} className="shrink-0 rounded-full bg-rec-red px-3 py-1.5 text-[calc(12px*var(--dt))] font-semibold text-white">
        Sichern
      </button>
    </div>
  );
}

/** Hinweise mit Handlungsbedarf (nur dann prominent): zurückgelegter Stand, eingeschränkte Speichersicherheit, Abgleich */
function QuietWarnings() {
  const st = useSaveStatus();
  const syncOn = useStore((s) => s.settings.supabase.autoSync && !!s.settings.supabase.url);
  const [confirmDrop, setConfirmDrop] = useState(false);
  useEffect(() => {
    // zurückgelegter Stand überdauert Neustarts – Hinweis wieder anzeigen
    if (st.wipedElsewhere) return;
    void readStash().then((t) => {
      if (!t) return;
      try {
        const p = JSON.parse(t) as { exportedAt?: string; data?: { sessions?: unknown[] } };
        useSaveStatus.setState({ wipedElsewhere: { at: Date.parse(p.exportedAt ?? '') || Date.now(), sessions: p.data?.sessions?.length ?? 0 } });
      } catch {
        /* ignore */
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const box = 'mb-3 flex items-start gap-2.5 rounded-2xl px-3.5 py-2.5 text-[calc(12.5px*var(--dt))] ring-1';
  const btn = 'shrink-0 rounded-full px-3 py-1.5 text-[calc(12px*var(--dt))] font-semibold';
  if (st.wipedElsewhere)
    return (
      <div data-testid="wiped-elsewhere" role="alert" className={`${box} bg-rec-yellow/15 ring-rec-yellow/40`}>
        <span className="min-w-0 flex-1 leading-snug">
          <b className="font-semibold">Auf einem anderen Gerät wurden alle Daten gelöscht.</b> Der bisherige Stand dieses Geräts ({st.wipedElsewhere.sessions} Trainings) wurde nicht hochgeladen und liegt nur hier zurückgelegt.
        </span>
        <span className="flex shrink-0 flex-col gap-1.5">
          <button
            className={`${btn} bg-fg text-bg`}
            onClick={async () => {
              const t = await readStash();
              if (t) await backupNow({ text: t, filename: `stimulus-geraetestand-${dateKey()}.json` });
            }}
          >
            Sichern
          </button>
          {confirmDrop ? (
            <button
              className={`${btn} bg-rec-red text-white`}
              onClick={async () => {
                await dropStash();
                useSaveStatus.setState({ wipedElsewhere: null });
              }}
            >
              Endgültig verwerfen
            </button>
          ) : (
            <button className={`${btn} bg-fg/10`} onClick={() => setConfirmDrop(true)}>
              Verwerfen
            </button>
          )}
        </span>
      </div>
    );
  if (st.degraded && !st.degradedDismissed)
    return (
      <div data-testid="save-degraded" role="status" className={`${box} bg-rec-yellow/15 ring-rec-yellow/40`}>
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rec-yellow" />
        <span className="min-w-0 flex-1 leading-snug">
          <b className="font-semibold">Eingeschränkte Speichersicherheit:</b> {st.degraded.reason}. Deine Eingaben werden gespeichert, aber nur noch in einer Kopie. Bitte ein Backup sichern.
        </span>
        <span className="flex shrink-0 flex-col gap-1.5">
          <button className={`${btn} bg-fg text-bg`} onClick={() => void backupNow()}>
            Sichern
          </button>
          <button className={`${btn} bg-fg/10`} onClick={() => useSaveStatus.setState({ degradedDismissed: true })}>
            Später
          </button>
        </span>
      </div>
    );
  if (syncOn && st.sync.state === 'auth')
    return (
      <div data-testid="sync-auth" role="status" className={`${box} bg-rec-yellow/15 ring-rec-yellow/40`}>
        <span className="min-w-0 flex-1 leading-snug">
          <b className="font-semibold">Cloud-Anmeldung abgelaufen.</b> Deine Eingaben sind lokal gespeichert, werden aber nicht mehr abgeglichen. Bitte im Profil unter „Cloud-Synchronisation“ neu anmelden.
        </span>
        <a href="#profil" className={`${btn} bg-fg text-bg`}>
          Anmelden
        </a>
      </div>
    );
  // Abgleich scheitert dauerhaft (nicht nur offline): erst nach 12 Stunden prominent
  if (syncOn && st.sync.state === 'error' && st.sync.failingSince && Date.now() - st.sync.failingSince > 12 * 3600_000 && syncPending())
    return (
      <div data-testid="sync-error" role="status" className={`${box} bg-rec-yellow/15 ring-rec-yellow/40`}>
        <span className="min-w-0 flex-1 leading-snug">
          <b className="font-semibold">Cloud-Abgleich scheitert seit {ago(st.sync.failingSince)}.</b> Deine Eingaben sind lokal gespeichert. {st.sync.error}
        </span>
        <button className={`${btn} bg-fg text-bg`} onClick={() => void backupNow()}>
          Sichern
        </button>
      </div>
    );
  return null;
}
