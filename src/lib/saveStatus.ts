import { create } from 'zustand';

/**
 * Tatsächlicher Speicher- und Abgleichszustand (P1-2). Lokales Speichern und Cloud-Abgleich werden getrennt geführt:
 * „lokal gespeichert“ heißt nie „synchronisiert“.
 *
 * Lokal: ok (beide Kopien geschrieben) · eingeschränkt (nur eine Kopie – Ersatzkopie voll oder Hauptspeicher nicht
 * verfügbar) · fehlgeschlagen (keine Kopie – Änderungen nur im Arbeitsspeicher).
 * Cloud: aus · läuft · synchronisiert · offline (lokal gespeichert) · fehlgeschlagen · Anmeldung abgelaufen;
 * „ausstehend“ ergibt sich aus lokalen Änderungen nach dem letzten erfolgreichen Abgleich (siehe sync.ts).
 */
export type SyncState = 'off' | 'syncing' | 'ok' | 'offline' | 'error' | 'auth';

export const useSaveStatus = create<{
  error: string | null;
  lastOk: number | null;
  failedAt: number | null;
  /** nur eine der beiden lokalen Kopien wird geschrieben: welche fehlt, seit wann, Grund */
  degraded: { missing: 'ls' | 'idb'; since: number; reason: string } | null;
  /** Hinweis zu „eingeschränkt“ in dieser Sitzung ausgeblendet */
  degradedDismissed: boolean;
  /** Laden gescheitert → Schreiben gesperrt, bis die App neu geöffnet wird */
  loadFailed: boolean;
  /** beim Laden aus der Ersatzkopie zurückgeholte Trainings / Essenseinträge */
  recovered: { sessions: number; food: number } | null;
  /** beim Laden waren gespeicherte Einträge beschädigt (nicht lesbar); ergänzt aus dem letzten Wiederherstellungspunkt? */
  damaged: { entries: number; fromSnapshot: boolean } | null;
  /** Cloud-Abgleich: Zustand, letzter Erfolg, letzte Fehlermeldung, Fehler seit */
  sync: { state: SyncState; lastOk: number | null; error: string | null; failingSince: number | null };
  /** auf einem anderen Gerät wurden alle Daten gelöscht; der bisherige Stand dieses Geräts liegt zurückgelegt bereit */
  wipedElsewhere: { at: number; sessions: number } | null;
  /** diese Instanz schreibt nicht (die App ist in einem anderen Tab/Fenster geöffnet) */
  readOnly: boolean;
}>(() => ({
  error: null,
  lastOk: null,
  failedAt: null,
  degraded: null,
  degradedDismissed: false,
  loadFailed: false,
  recovered: null,
  damaged: null,
  sync: { state: 'off', lastOk: null, error: null, failingSince: null },
  wipedElsewhere: null,
  readOnly: false,
}));

export function reportSave(ok: boolean, error?: string, degraded?: { missing: 'ls' | 'idb'; reason: string } | null) {
  if (ok)
    useSaveStatus.setState((s) => ({
      error: null,
      lastOk: Date.now(),
      failedAt: null,
      degraded: degraded ? { ...degraded, since: s.degraded?.missing === degraded.missing ? s.degraded.since : Date.now() } : null,
    }));
  else useSaveStatus.setState((s) => ({ error: error ?? 'Speichern fehlgeschlagen', failedAt: s.failedAt ?? Date.now() }));
}

export function reportLoadFailed() {
  useSaveStatus.setState({ loadFailed: true });
}

export function reportDamaged(entries: number, fromSnapshot: boolean) {
  useSaveStatus.setState({ damaged: { entries, fromSnapshot } });
}

export function reportRecovered(sessions: number, food: number) {
  useSaveStatus.setState({ recovered: { sessions, food } });
}

export function reportSync(state: SyncState, error: string | null = null) {
  useSaveStatus.setState((s) => ({
    sync: {
      state,
      lastOk: state === 'ok' ? Date.now() : s.sync.lastOk,
      error: state === 'ok' || state === 'off' ? null : state === 'syncing' ? s.sync.error : error,
      failingSince: state === 'error' || state === 'auth' ? (s.sync.failingSince ?? Date.now()) : state === 'ok' || state === 'off' ? null : s.sync.failingSince,
    },
  }));
}
