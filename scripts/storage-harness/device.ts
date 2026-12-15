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
