import { exportData, idbStorage, migrate, useStore } from './store';
import { clearDemo, generateDemo } from './demo';
import type { AppData } from './types';

/**
 * Beispielmodus als getrennter Datenbestand:
 * • Beim Start wird dein kompletter echter Stand unter einem eigenen Schlüssel gesichert, die App zeigt dann
 *   ausschließlich Beispieldaten (eigene Übungen, Profil und Lebensmittel bleiben als Grundlage).
 * • Rekorde, Prognosen und Lernfunktionen sehen dadurch nie fiktive und echte Daten zusammen.
 * • Abgleich und Backups sind im Beispielmodus pausiert.
 * • „Beispieldaten beenden“ stellt den gesicherten Stand unverändert wieder her; Einträge im Beispielmodus werden verworfen.
 */
export const REAL_KEY = 'stimulus-real-backup';

export function demoBase(real: AppData): AppData {
  return migrate({
    ...real,
    sessions: [],
    body: [],
    nutrition: {},
    checkIns: {},
    activities: [],
    awayDays: [],
    trips: [],
    availability: {},
    volumeAdjust: {},
    weekTargets: {},
    timer: null,
    deleted: {},
    demoBackup: undefined,
    settings: { ...real.settings, timeFactor: 1, timeSamples: 0, supabase: { ...real.settings.supabase, autoSync: false } },
  });
}

export async function enterDemo(): Promise<void> {
  const real = exportData();
  if (real.demoMode) return;
  const json = JSON.stringify({ ...real, timer: null });
  await idbStorage.setItem(REAL_KEY, json);
  // Sicherung prüfen, bevor irgendetwas ersetzt wird
  const check = await idbStorage.getItem(REAL_KEY);
  if (check !== json) throw new Error('Deine Daten konnten nicht gesichert werden – Beispieldaten wurden nicht geladen.');
  const demo = generateDemo(demoBase(real));
  delete demo.demoBackup;
  useStore.getState().replaceAll({ ...demo, demoMode: true });
}

export async function exitDemo(): Promise<'restored' | 'cleared'> {
  const raw = await idbStorage.getItem(REAL_KEY);
  if (raw) {
    useStore.getState().replaceAll({ ...migrate(JSON.parse(raw) as AppData), demoMode: false });
    await idbStorage.removeItem(REAL_KEY);
    return 'restored';
  }
  // ältere Beispieldaten ohne getrennte Sicherung: Beispiele entfernen, echte Einträge bleiben
  useStore.getState().replaceAll({ ...clearDemo(exportData()), demoMode: false });
  return 'cleared';
}
