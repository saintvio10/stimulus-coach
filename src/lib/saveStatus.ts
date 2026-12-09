import { create } from 'zustand';

/** Ergebnis des letzten Speicherversuchs (IndexedDB bzw. LocalStorage) – für einen sichtbaren Hinweis bei Fehlern */
export const useSaveStatus = create<{ error: string | null; lastOk: number | null; failedAt: number | null }>(() => ({ error: null, lastOk: null, failedAt: null }));

export function reportSave(ok: boolean, error?: string) {
  if (ok) useSaveStatus.setState({ error: null, lastOk: Date.now(), failedAt: null });
  else useSaveStatus.setState((s) => ({ error: error ?? 'Speichern fehlgeschlagen', failedAt: s.failedAt ?? Date.now() }));
}
