// Geräte-Sync: Zusammenführen pro Datensatz (P3/P4) – ohne Server, nur die Merge-Logik
import { defaultData } from '../src/lib/store';
import { mergeData, sameContent, syncMerge } from '../src/lib/merge';
import type { AppData, Session } from '../src/lib/types';

let fails = 0;
const ok = (c: boolean, m: string) => {
  if (!c) fails++;
  console.log(`${c ? '✓' : '✗'} ${m}`);
};
const T0 = Date.parse('2027-03-01T17:00:00+01:00');
const ses = (id: string, date: string, start: number, done: number, open = 0, status: Session['status'] = 'done'): Session => ({
  id,
  date,
  startedAt: start,
  endedAt: status === 'done' ? start + 3600_000 : undefined,
  status,
  title: 'T',
  split: 'full',
  plannedMinutes: 60,
  exercises: [
    {
      uid: `${id}-e1`,
      exerciseId: 'preacher-curl',
      repMin: 8,
      repMax: 12,
      targetRir: 1,
      restSec: 120,
      recWeight: 20,
      skipped: false,
      note: '',
      sets: [
        ...Array.from({ length: done }, (_, i) => ({ id: `${id}-s${i}`, weight: 20, reps: 10, rir: 1, failure: false, done: true, note: '', doneAt: start + (i + 1) * 180_000 })),
        ...Array.from({ length: open }, (_, i) => ({ id: `${id}-o${i}`, weight: 20, reps: 10, rir: 1, failure: false, done: false, note: '' })),
      ],
    },
  ],
});
const base = (): AppData => {
  const d = defaultData();
  d.sessions = [ses('A', '2027-02-26', T0 - 3 * 86400_000, 3)];
  d.updatedAt = T0 - 3 * 86400_000;
  return d;
};

// 1) Beide Geräte trainieren offline unterschiedlich → beide Einheiten bleiben, keine Duplikate
{
  const a = base();
  const b = base();
  a.sessions.push(ses('B', '2027-02-28', T0 - 86400_000, 3));
  a.updatedAt = T0 - 86400_000;
  b.sessions.push(ses('C', '2027-03-01', T0, 4));
  b.updatedAt = T0;
  const m = syncMerge(a, b);
  ok(m.sessions.map((s) => s.id).join(',') === 'A,B,C', 'Offline auf zwei Geräten: alle Einheiten erhalten (A,B,C), keine Duplikate');
  const m2 = syncMerge(b, a);
  ok(sameContent(m, { ...m2, settings: { ...m2.settings, supabase: m.settings.supabase } }), 'Reihenfolge der Geräte egal (gleiches Ergebnis)');
}
// 2) Gelöscht auf Gerät A, unverändert auf Gerät B → bleibt gelöscht (auch wenn B neuer ist)
{
  const a = base();
  const b = base();
  a.sessions = [];
  a.deleted = { A: T0 - 3600_000 };
  a.updatedAt = T0 - 3600_000;
  b.updatedAt = T0; // B hat danach etwas anderes geändert
  b.availability['2027-03-02'] = 'yes';
  const m = syncMerge(a, b);
  ok(!m.sessions.some((s) => s.id === 'A'), 'Gelöschte Einheit taucht vom anderen Gerät nicht wieder auf');
  ok(m.availability['2027-03-02'] === 'yes', '… und die andere Änderung von B bleibt erhalten');
}
// 3) Gleiche laufende Einheit auf zwei Geräten → Sätze werden zusammengeführt
{
  const a = base();
  const b = base();
  const sa = ses('L', '2027-03-01', T0, 2, 2, 'active');
  const sb = structuredClone(sa);
  // Gerät B hakt danach Satz 3 ab
  sb.exercises[0].sets[2] = { ...sb.exercises[0].sets[2], done: true, doneAt: T0 + 9 * 60_000 };
  a.sessions.push(sa);
  b.sessions.push(sb);
  a.updatedAt = T0 + 8 * 60_000;
  b.updatedAt = T0 + 9 * 60_000;
  const m = syncMerge(a, b);
  const L = m.sessions.find((s) => s.id === 'L')!;
  ok(L.exercises[0].sets.filter((x) => x.done).length === 3, 'Laufendes Training: erledigte Sätze beider Geräte bleiben (3)');
  ok(m.sessions.filter((s) => s.status === 'active').length === 1, 'Genau ein laufendes Training');
}
// 4) Zwei verschiedene laufende Trainings → das zuletzt aktive läuft weiter, das andere wird abgeschlossen
{
  const a = base();
  const b = base();
  a.sessions.push(ses('X', '2027-03-01', T0, 2, 2, 'active'));
  b.sessions.push(ses('Y', '2027-03-01', T0 + 3 * 60_000, 3, 1, 'active'));
  const m = syncMerge(a, b);
  ok(m.sessions.filter((s) => s.status === 'active').map((s) => s.id).join() === 'Y', 'Zwei laufende Trainings: das zuletzt aktive (Y) läuft weiter');
  ok(m.sessions.find((s) => s.id === 'X')?.status === 'done' && m.sessions.find((s) => s.id === 'X')!.exercises[0].sets.length === 2, '… X wird mit seinen 2 erledigten Sätzen abgeschlossen (nichts verloren)');
}
// 5) Uhrzeitabweichung: Gerät A geht 2 Tage vor → kann keine Trainings von B löschen
{
  const a = base();
  const b = base();
  a.updatedAt = T0 + 2 * 86400_000; // falsche Uhr
  a.settings.defaultMinutes = 45;
  b.sessions.push(ses('Z', '2027-03-01', T0, 4));
  b.updatedAt = T0;
  const m = syncMerge(a, b);
  ok(m.sessions.some((s) => s.id === 'Z'), 'Falsche Geräteuhr: Training von B bleibt erhalten');
  ok(m.settings.defaultMinutes === 45, '… nur Einstellungen folgen dem (vermeintlich) neueren Stand');
}
// 6) Duplikaterkennung nur über die Kennung (Befund N4b): andere Kennung = eigenständiges Training, auch bei gleicher
//    Startzeit und gleichem Inhalt – im Zweifel ein Datensatz mehr statt eines unwiederbringlich gelöschten
{
  const a = base();
  const b = base();
  b.sessions.push({ ...ses('A2', '2027-02-26', T0 - 3 * 86400_000 + 5000, 3) });
  const m = syncMerge(a, b);
  ok(m.sessions.filter((s) => s.date === '2027-02-26').length === 2, 'Gleicher Inhalt, andere Kennung: beide Trainings bleiben');
  const c = base();
  const d = base();
  const m2 = syncMerge(c, d);
  ok(m2.sessions.filter((s) => s.date === '2027-02-26').length === 1, 'Gleiche Kennung auf zwei Geräten: ein Training, kein Duplikat');
}
// 6b) Import: nur die Kennung entscheidet – ein inhaltsgleiches Training mit anderer Kennung zur selben Zeit wird übernommen
{
  const a = base();
  const inc = base();
  inc.sessions = [{ ...ses('IMP', '2027-02-26', T0 - 3 * 86400_000 + 5000, 3) }];
  const { data, report } = mergeData(a, inc);
  ok(data.sessions.filter((s) => s.date === '2027-02-26').length === 2 && report.added === 1, 'Import: inhaltsgleiches Training mit anderer Kennung wird übernommen, nicht übersprungen');
  const again = mergeData(data, inc);
  ok(again.data.sessions.filter((s) => s.date === '2027-02-26').length === 2, 'Import derselben Datei ein zweites Mal: keine Doppelung (gleiche Kennung)');
}
// 7) Körperdaten/Ernährung: Einträge beider Geräte, gelöschte Mahlzeit bleibt weg; Zugangsdaten bleiben lokal
{
  const a = base();
  const b = base();
  a.body = [{ id: 'b1', date: '2027-02-27', weight: 75.2 }];
  b.body = [{ id: 'b2', date: '2027-02-28', weight: 75.4 }];
  a.nutrition['2027-03-01'] = { entries: [{ id: 'f1', name: 'Quark', kcal: 300, protein: 40 }], creatine: true };
  b.nutrition['2027-03-01'] = { entries: [{ id: 'f1', name: 'Quark', kcal: 300, protein: 40 }, { id: 'f2', name: 'Reis', kcal: 500, protein: 10 }], creatine: false };
  a.deleted = { f2: T0 };
  a.settings.supabase = { url: 'https://a', anonKey: 'k', autoSync: true };
  b.updatedAt = T0 + 1000;
  const m = syncMerge(a, b);
  ok(m.body.length === 2, 'Körpergewicht beider Geräte erhalten');
  ok(m.nutrition['2027-03-01'].entries.map((e) => e.id).join() === 'f1' && m.nutrition['2027-03-01'].creatine, 'Mahlzeiten vereinigt, gelöschte bleibt gelöscht, Kreatin-Haken bleibt');
  ok(m.settings.supabase.url === 'https://a', 'Sync-Zugangsdaten bleiben gerätebezogen');
}
// 8) Abgeschlossen schlägt laufend (gleiche ID), keine offenen Sätze in abgeschlossener Einheit
{
  const a = base();
  const b = base();
  a.sessions.push(ses('D', '2027-03-01', T0, 2, 2, 'active'));
  b.sessions.push(ses('D', '2027-03-01', T0, 4, 0, 'done'));
  const m = syncMerge(a, b);
  const D = m.sessions.find((s) => s.id === 'D')!;
  ok(D.status === 'done' && D.exercises[0].sets.every((x) => x.done) && D.exercises[0].sets.length === 4, 'Abgeschlossen schlägt laufend; nur erledigte Sätze');
}

console.log(fails ? `${fails} Fehler` : 'Alle Prüfungen bestanden');
if (fails) (globalThis as { process?: { exit: (n: number) => void } }).process?.exit(1);
