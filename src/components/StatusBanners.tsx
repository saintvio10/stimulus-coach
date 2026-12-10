import { useState } from 'react';
import { AlertTriangle, FlaskConical } from 'lucide-react';
import { useStore } from '../lib/store';
import { exitDemo } from '../lib/demoMode';
import { useSaveStatus } from '../lib/saveStatus';
import { backupNow } from '../lib/backup';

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
          {[st.recovered.sessions && `${st.recovered.sessions} ${st.recovered.sessions === 1 ? 'Training' : 'Trainings'}`, st.recovered.food && `${st.recovered.food} Essenseinträge`].filter(Boolean).join(' und ')} aus der Ersatzkopie, die zuvor nicht in der Hauptspeicherung angekommen
          {st.recovered.sessions + st.recovered.food === 1 ? ' ist' : ' sind'}.
        </span>
        <button onClick={() => useSaveStatus.setState({ recovered: null })} className="shrink-0 rounded-full bg-rec-green px-3 py-1.5 text-[calc(12px*var(--dt))] font-semibold text-black">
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
  if (!st.error) return null;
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
