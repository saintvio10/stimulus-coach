import { useEffect, useState } from 'react';
import { Button, Input, Sheet } from './ui';
import { useStore } from '../lib/store';
import { backupNow } from '../lib/backup';
import { currentUser, wipeEverywhere, wipeThisDevice } from '../lib/sync';
import { useToast } from '../lib/hooks';

/**
 * „Alle Daten löschen“ in zwei ausdrücklich getrennten Varianten (P1-5):
 * A – nur dieses Gerät: lokal alles entfernen, Gerät abmelden, Cloud unverändert (später bewusst wieder laden möglich).
 * B – alle Geräte: mehrstufig bestätigt, vorher Backup angeboten, Löschung auf dem Server geprüft, erst dann lokal;
 *     ohne Verbindung keine vorgetäuschte Löschung. Das Benutzerkonto bleibt bestehen.
 */
export function DeleteDataSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const sb = useStore((s) => s.settings.supabase);
  const toast = useToast((t) => t.show);
  const [step, setStep] = useState<'choose' | 'local' | 'all1' | 'all2'>('choose');
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const syncConfigured = !!sb.url && !!sb.anonKey;
  useEffect(() => {
    if (!open) return;
    setStep('choose');
    setWord('');
    setErr(null);
    if (syncConfigured)
      currentUser()
        .then((u) => setSignedIn(!!u))
        .catch(() => setSignedIn(false));
  }, [open, syncConfigured]);
  const close = () => !busy && onClose();
  const txt = 'text-[calc(13px*var(--dt))] leading-snug text-muted';
  return (
    <Sheet open={open} onClose={close} title={step === 'choose' ? 'Daten löschen' : step === 'local' ? 'Nur auf diesem Gerät löschen' : 'Auf allen Geräten löschen'}>
      {step === 'choose' && (
        <div className="flex flex-col gap-3" data-testid="delete-choose">
          <div className="rounded-2xl bg-bg p-3.5">
            <div className="font-semibold">Nur auf diesem Gerät</div>
            <p className={`mt-1 ${txt}`}>
              Entfernt alle Trainings, Einstellungen und Sicherungsstände auf diesem Gerät{syncConfigured ? ' und meldet es von der Cloud-Synchronisation ab. Die Cloud-Daten bleiben unverändert und lassen sich nach einer erneuten Anmeldung wieder laden' : ''}.
            </p>
            <Button className="mt-3" variant="secondary" onClick={() => setStep('local')}>
              Nur dieses Gerät …
            </Button>
          </div>
          <div className="rounded-2xl bg-bg p-3.5">
            <div className="font-semibold">Auf allen Geräten</div>
            <p className={`mt-1 ${txt}`}>Löscht alle Trainings- und App-Daten auf diesem Gerät, in der Cloud und – beim nächsten Abgleich – auf allen anderen Geräten. Dein Benutzerkonto bleibt bestehen.</p>
            {syncConfigured && signedIn ? (
              <Button className="mt-3" variant="danger" onClick={() => setStep('all1')}>
                Auf allen Geräten …
              </Button>
            ) : (
              <p className="mt-2 text-[calc(12.5px*var(--dt))] text-muted">Nur mit eingerichteter Cloud-Synchronisation und Anmeldung möglich.</p>
            )}
          </div>
        </div>
      )}
      {step === 'local' && (
        <div className="flex flex-col gap-3" data-testid="delete-local">
          <p className={txt}>Alle Daten auf diesem Gerät werden gelöscht. Exportiere vorher ein Backup, wenn du sie behalten möchtest.{syncConfigured ? ' Das Gerät wird von der Synchronisation abgemeldet; die Cloud-Daten bleiben erhalten.' : ''}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setStep('choose')}>
              Zurück
            </Button>
            <Button variant="secondary" onClick={() => void backupNow()}>
              Backup sichern
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await wipeThisDevice();
                  toast('Daten auf diesem Gerät gelöscht');
                  onClose();
                } catch (e) {
                  setErr((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Auf diesem Gerät löschen
            </Button>
          </div>
          {err && <p className="text-[calc(12.5px*var(--dt))] text-rec-red">{err}</p>}
        </div>
      )}
      {step === 'all1' && (
        <div className="flex flex-col gap-3" data-testid="delete-all-1">
          <p className={txt}>
            <b className="text-fg">Das lässt sich nicht rückgängig machen.</b> Gelöscht werden alle Trainings, Körperdaten, Ernährung und Einstellungen – hier, in der Cloud und auf allen anderen Geräten. Geräte, die gerade offline sind, laden ihren alten Stand danach nicht mehr hoch.
          </p>
          <p className={txt}>Sichere vorher ein Backup, wenn du die Daten behalten möchtest.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setStep('choose')}>
              Zurück
            </Button>
            <Button variant="secondary" onClick={() => void backupNow()}>
              Backup sichern
            </Button>
            <Button variant="danger" onClick={() => setStep('all2')}>
              Weiter
            </Button>
          </div>
        </div>
      )}
      {step === 'all2' && (
        <div className="flex flex-col gap-3" data-testid="delete-all-2">
          <label className={txt} htmlFor="wipe-word">
            Zur Bestätigung <b className="text-fg">LÖSCHEN</b> eingeben:
          </label>
          <Input id="wipe-word" autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setStep('all1')}>
              Zurück
            </Button>
            <Button
              variant="danger"
              disabled={busy || word.trim() !== 'LÖSCHEN'}
              onClick={async () => {
                setBusy(true);
                setErr(null);
                try {
                  await wipeEverywhere();
                  toast('Auf allen Geräten gelöscht – auf dem Server bestätigt');
                  onClose();
                } catch (e) {
                  setErr((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Wird gelöscht …' : 'Endgültig auf allen Geräten löschen'}
            </Button>
          </div>
          {err && (
            <p role="alert" className="text-[calc(12.5px*var(--dt))] text-rec-red">
              {err}
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}
