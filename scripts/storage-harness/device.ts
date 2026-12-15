// Ein „Gerät“ für den Speicher-Prüfstand: lädt den gespeicherten Stand (Neustart der App), führt Aktionen aus und
// endet entweder normal (alle Schreibvorgänge abgeschlossen) oder per „crash“ sofort – dann kommen noch laufende
// IndexedDB-Schreibvorgänge nie an (wie beim Beenden der App durch iOS).
// Aufruf: node --import tsx --import ./register.mjs --import ./ls-shim.mjs device.ts '<Programm als JSON>'
// Umgebung: DEV_DIR (Gerätespeicher), SERVER (Cloud-Datei), ROOT (Quellstand, Standard: dieses Repository)
// @ts-expect-error – Node-Typen sind im Projekt nicht installiert
import { writeSync } from 'node:fs';
import type { AppData, Session } from '../../src/lib/types';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const process = (globalThis as any).process as { env: Record<string, string | undefined>; argv: string[]; execPath: string; exitCode?: number; exit: (c: number) => never };

type Op =
  | { op: 'seed'; state?: Partial<AppData> }
  | { op: 'start'; title?: string }
  | { op: 'addEx'; id: string }
  | { op: 'miss'; ex: number }
  | { op: 'weight'; ex: number; set: number; w: number }
  | { op: 'reps'; ex: number; set: number; r: number }
  | { op: 'done'; ex: number; set: number }
  | { op: 'undone'; ex: number; set: number }
  | { op: 'addSet'; ex: number }
  | { op: 'removeSet'; ex: number; set: number }
  | { op: 'exNote'; ex: number; text: string }
  | { op: 'setNote'; ex: number; set: number; text: string }
  | { op: 'finish' }
  | { op: 'deleteSession'; title: string }
  | { op: 'body'; date: string; weight: number }
  | { op: 'settings'; defaultMinutes: number }
  | { op: 'avail'; date: string; value: 'yes' | 'no' | 'maybe' | null }
  | { op: 'install' }
  | { op: 'appStart' }
  | { op: 'profile'; weight?: number; name?: string }
  | { op: 'spw'; n: number }
  | { op: 'lockEx'; id: string; locked: boolean }
  | { op: 'customEx'; id: string; name: string }
  | { op: 'removeEx'; id: string }
  | { op: 'away'; date: string; on: boolean }
  | { op: 'strip' }
  | { op: 'note'; ex: number; set?: number; text: string }
  | { op: 'backfill'; date: string }
  | { op: 'resetAll' }
  | { op: 'history'; weeks: number; spw?: number }
  | { op: 'delUndo'; title: string }
  | { op: 'undo' }
  | { op: 'complete'; date: string; v: boolean }
  | { op: 'sleep'; date: string; h?: number }
  | { op: 'wipeLocal' }
  | { op: 'wipeAll' }
  | { op: 'login' }
  | { op: 'pending' }
  | { op: 'stash' }
  | { op: 'sync' }
  | { op: 'pull' }
  | { op: 'wait'; ms: number }
  | { op: 'flush' }
  | { op: 'crash' }
  | { op: 'mutateDuringLoad' }
  | { op: 'dump' }
  | { op: 'status' };

const root = process.env.ROOT ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const program = JSON.parse(process.argv[2] ?? '[]') as Op[];
const g = globalThis as unknown as { __idbPending: number };

// Aktion „während des Ladens“ (vor Abschluss der Hydrierung) – prüft, dass sie den gespeicherten Stand nicht überschreibt
const early = program.some((o) => o.op === 'mutateDuringLoad');
const storeMod = await import(`${root}/src/lib/store.ts`);
const { useStore, exportData } = storeMod as typeof import('../../src/lib/store');
if (early) useStore.getState().mutate((d) => void (d.profile.name = 'früh'));
await new Promise<void>((r) => (useStore.persist.hasHydrated() ? r() : useStore.persist.onFinishHydration(() => r())));

const st = () => useStore.getState();
const act = (): Session => st().sessions.find((s) => s.status === 'active')!;
const ex = (i: number) => act().exercises[i];
/** Satz per Index; negativ = von hinten (-1 = letzter Satz) */
const setAt = (i: number, k: number) => ex(i).sets[k < 0 ? ex(i).sets.length + k : k];
const out: unknown[] = [];

for (const o of program) {
  switch (o.op) {
    case 'seed': {
      const d = storeMod.defaultData() as AppData;
      d.settings.onboarded = true;
      d.settings.supabase = { url: 'https://fake.supabase.local', anonKey: 'test-anon', autoSync: false };
      st().replaceAll({ ...d, ...(o.state ?? {}) } as AppData);
      break;
    }
    case 'start': {
      const id = st().startSession(null, o.title ?? 'Test');
      st().addExerciseToSession(id, st().exercises.find((e) => e.id === 'chest-press')!, undefined, 3);
      break;
    }
    case 'addEx':
      st().addExerciseToSession(act().id, st().exercises.find((e) => e.id === o.id)!);
      break;
    case 'miss':
      st().missExercise(act().id, ex(o.ex).uid);
      break;
    case 'weight':
      st().updateSet(act().id, ex(o.ex).uid, ex(o.ex).sets[o.set].id, { weight: o.w });
      break;
    case 'reps':
      st().updateSet(act().id, ex(o.ex).uid, ex(o.ex).sets[o.set].id, { reps: o.r });
      break;
    case 'done': {
      const s = ex(o.ex).sets[o.set];
      st().updateSet(act().id, ex(o.ex).uid, s.id, { done: true, weight: s.weight ?? 40, reps: s.reps ?? 10, rir: 1, rirSet: true });
      break;
    }
    case 'undone':
      st().updateSet(act().id, ex(o.ex).uid, ex(o.ex).sets[o.set].id, { done: false });
      break;
    case 'addSet':
      st().addSet(act().id, ex(o.ex).uid);
      break;
    case 'removeSet':
      st().removeSet(act().id, ex(o.ex).uid, setAt(o.ex, o.set).id);
      break;
    case 'exNote':
      st().patchExercise(act().id, ex(o.ex).uid, { note: o.text });
      break;
    case 'setNote':
      st().updateSet(act().id, ex(o.ex).uid, ex(o.ex).sets[o.set].id, { note: o.text });
      break;
    case 'finish':
      st().finishSession(act().id, []);
      break;
    case 'deleteSession':
      st().deleteSession(st().sessions.find((s) => s.title === o.title)!.id);
      break;
    case 'body':
      st().addBody({ date: o.date, weight: o.weight } as never);
      break;
    case 'avail':
      st().setAvailability(o.date, o.value);
      break;
    case 'install':
      // echte Neuinstallation: Zugangsdaten eintragen (wie im Profil) und Einrichtung mit „Später“ abschließen (wie StartScreen)
      st().mutate((d) => Object.assign(d.settings.supabase, { url: 'https://fake.supabase.local', anonKey: 'test-anon', autoSync: false }));
      st().mutate((d) => {
        d.planOptions.askedOn = new Date().toISOString().slice(0, 10);
        d.settings.onboarded = true;
      });
      break;
    case 'appStart':
      st().runAdaptation(); // läuft in der App bei jedem Start
      break;
    case 'profile':
      st().mutate((d) => {
        if (o.weight != null) d.profile.weight = o.weight;
        if (o.name != null) d.profile.name = o.name;
      });
      break;
    case 'spw':
      st().mutate((d) => void (d.settings.sessionsPerWeek = o.n));
      break;
    case 'lockEx':
      st().mutate((d) => void (d.exercises.find((e) => e.id === o.id)!.locked = o.locked));
      break;
    case 'customEx':
      st().mutate((d) => void d.exercises.push({ ...JSON.parse(JSON.stringify(d.exercises.find((e) => e.id === 'chest-press')!)), id: o.id, name: o.name, custom: true }));
      break;
    case 'removeEx':
      st().mutate((d) => void (d.exercises = d.exercises.filter((e) => e.id !== o.id)));
      break;
    case 'away':
      st().setAway(o.date, o.on);
      break;
    case 'note':
      if (o.set == null) st().patchExercise(act().id, ex(o.ex).uid, { note: o.text });
      else st().updateSet(act().id, ex(o.ex).uid, setAt(o.ex, o.set).id, { note: o.text });
      break;
    case 'backfill': {
      // Training für einen vergangenen Tag nachtragen (wie „Frühere Wochen“): gleiche Übungen, alle Sätze abhaken, speichern
      const id = st().backfillSession(o.date, {});
      if (!id) break;
      const s0 = st().sessions.find((x) => x.id === id)!;
      if (!s0.exercises.length) st().addExerciseToSession(id, st().exercises.find((e) => e.id === 'chest-press')!, undefined, 2);
      const s1 = st().sessions.find((x) => x.id === id)!;
      for (const e of s1.exercises) for (const x of e.sets) st().updateSet(id, e.uid, x.id, { done: true, weight: 40, reps: 10, rir: 1 });
      st().finishSession(id, []);
      break;
    }
    case 'delUndo': {
      // wie im Verlauf: löschen mit „Rückgängig“-Hinweis
      const { withUndo } = (await import(`${root}/src/lib/undo.ts`)) as typeof import('../../src/lib/undo');
      const id = st().sessions.find((x) => x.title === o.title)!.id;
      withUndo('Training gelöscht', ['sessions'], () => st().deleteSession(id));
      break;
    }
    case 'undo': {
      const { useToast } = (await import(`${root}/src/lib/hooks.ts`)) as typeof import('../../src/lib/hooks');
      (useToast.getState() as unknown as { action?: { run: () => void } }).action?.run();
      break;
    }
    case 'wipeLocal':
    case 'wipeAll': {
      const m = (await import(`${root}/src/lib/sync.ts`)) as typeof import('../../src/lib/sync');
      try {
        if (o.op === 'wipeLocal') await m.wipeThisDevice();
        else out.push({ wipe: await m.wipeEverywhere() });
      } catch (e) {
        out.push({ wipe: 'error', message: (e as Error).message });
      }
      break;
    }
    case 'login': {
      const m = (await import(`${root}/src/lib/sync.ts`)) as typeof import('../../src/lib/sync');
      await m.signIn('test@example.invalid', 'x');
      break;
    }
    case 'pending': {
      const m = (await import(`${root}/src/lib/sync.ts`)) as typeof import('../../src/lib/sync');
      out.push({ pending: m.syncPending() });
      break;
    }
    case 'stash': {
      out.push({ stash: await storeMod.readStash() });
      break;
    }
    case 'complete':
      st().setDayComplete(o.date, o.v);
      break;
    case 'sleep':
      st().setSleep(o.date, o.h);
      break;
    case 'history': {
      // echte Trainingshistorie aus der Planungslogik (Beispieldaten-Generator), als eigene Daten übernommen
      const { generateDemo } = (await import(`${root}/src/lib/demo.ts`)) as typeof import('../../src/lib/demo');
      const g = generateDemo(exportData() as AppData, o.weeks);
      g.sessions = g.sessions.map((x) => ({ ...x, demo: undefined }));
      g.body = g.body.map((x) => ({ ...x, demo: undefined }));
      g.demoBackup = undefined;
      st().replaceAll({ ...g, fieldAt: exportData().fieldAt } as AppData);
      break;
    }
    case 'resetAll': {
      // wie Profil → „Alle Daten löschen“ (Zugangsdaten zum Abgleich bleiben eingetragen, damit danach abgeglichen werden kann)
      const sb = st().settings.supabase;
      st().replaceAll(storeMod.defaultData() as AppData);
      st().mutate((d) => void (d.settings.supabase = { ...sb }));
      break;
    }
    case 'strip': {
      // Stand wie aus einer älteren App-Version: ohne Änderungszeitpunkte für Einstellungen & Co.
      const x = structuredClone(exportData()) as AppData & { fieldAt?: unknown };
      delete x.fieldAt;
      st().replaceAll(x);
      break;
    }
    case 'settings':
      st().mutate((d) => void (d.settings.defaultMinutes = o.defaultMinutes));
      break;
    case 'sync': {
      const { syncNow } = (await import(`${root}/src/lib/sync.ts`)) as typeof import('../../src/lib/sync');
      try {
        out.push({ sync: await syncNow() });
      } catch (e) {
        out.push({ sync: 'error', message: (e as Error).message });
      }
      break;
    }
    case 'pull': {
      const { pullState } = (await import(`${root}/src/lib/sync.ts`)) as typeof import('../../src/lib/sync');
      out.push({ pull: await pullState(true) });
      break;
    }
    case 'wait':
      await new Promise((r) => setTimeout(r, o.ms));
      break;
    case 'flush':
      while (g.__idbPending > 0) await new Promise((r) => setTimeout(r, 5));
      break;
    case 'crash':
      // sofort beenden: LocalStorage ist (synchron) geschrieben, verzögerte IndexedDB-Schreibvorgänge kommen nie an
      writeSync(1, JSON.stringify(out) + '\n');
      process.exit(0);
      break;
    case 'mutateDuringLoad':
      break;
    case 'dump':
      out.push({ dump: exportData() });
      break;
    case 'status': {
      while (g.__idbPending > 0) await new Promise((r) => setTimeout(r, 5));
      const { useSaveStatus } = (await import(`${root}/src/lib/saveStatus.ts`)) as typeof import('../../src/lib/saveStatus');
      out.push({ status: useSaveStatus.getState() });
      break;
    }
  }
}
while (g.__idbPending > 0) await new Promise((r) => setTimeout(r, 5));
writeSync(1, JSON.stringify(out) + '\n');
process.exit(0);
