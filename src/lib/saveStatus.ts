import { create } from 'zustand';

/** Ergebnis des letzten Speicherversuchs (IndexedDB bzw. LocalStorage) – für einen sichtbaren Hinweis bei Fehlern */
export const useSaveStatus = create<{
  error: string | null;
  lastOk: number | null;
  failedAt: number | null;
  /** Laden gescheitert → Schreiben gesperrt, bis die App neu geöffnet wird */
  loadFailed: boolean;
  /** beim Laden aus der Ersatzkopie zurückgeholte Trainings / Essenseinträge */
  recovered: { sessions: number; food: number } | null;
}>(() => ({ error: null, lastOk: null, failedAt: null, loadFailed: false, recovered: null }));

export function reportSave(ok: boolean, error?: string) {
  if (ok) useSaveStatus.setState({ error: null, lastOk: Date.now(), failedAt: null });
  else useSaveStatus.setState((s) => ({ error: error ?? 'Speichern fehlgeschlagen', failedAt: s.failedAt ?? Date.now() }));
}

export function reportLoadFailed() {
  useSaveStatus.setState({ loadFailed: true });
}

export function reportRecovered(sessions: number, food: number) {
  useSaveStatus.setState({ recovered: { sessions, food } });
}
