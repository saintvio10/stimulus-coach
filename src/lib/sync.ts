import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clearLocalCopies, defaultData, exportData, migrate, stashLocal, useStore } from './store';
import { sameContent, syncMerge } from './merge';
import { fieldKeys } from './fields';
import { reportSync, useSaveStatus } from './saveStatus';
import type { AppData } from './types';

/** Fehlerart beim Abgleich – bestimmt Status und Meldung (P1-2) */
export type SyncErrorKind = 'offline' | 'auth' | 'notSignedIn' | 'account' | 'server' | 'busy';
export class SyncError extends Error {
  constructor(
    public kind: SyncErrorKind,
    message: string,
  ) {
    super(message);
  }
}
const MSG: Record<SyncErrorKind, string> = {
  offline: 'Keine Verbindung – lokal gespeichert, Abgleich folgt automatisch.',
  auth: 'Anmeldung abgelaufen – bitte im Profil neu anmelden. Lokale Daten sind gespeichert.',
  notSignedIn: 'Nicht angemeldet.',
  account: 'Die Daten auf diesem Gerät gehören zu einem anderen Konto – bitte manuell hoch- oder herunterladen.',
  server: 'Server-Fehler beim Abgleich – lokal gespeichert, erneuter Versuch folgt.',
  busy: 'Server-Stand ändert sich gerade laufend – später erneut versuchen.',
};
const isNetwork = (e: unknown) => {
  const m = `${(e as { name?: string })?.name ?? ''} ${(e as { message?: string })?.message ?? ''}`;
  return (typeof navigator !== 'undefined' && navigator.onLine === false) || /fetch|network|load failed|timeout|ECONN|offline/i.test(m);
};
/** Antwortfehler des Servers einordnen: Netz → offline, 401/abgelaufenes Token → Anmeldung, sonst Serverfehler */
function classify(e: unknown): SyncError {
  if (e instanceof SyncError) return e;
  if (isNetwork(e)) return new SyncError('offline', MSG.offline);
  const m = `${(e as { message?: string })?.message ?? ''} ${(e as { code?: string })?.code ?? ''} ${(e as { status?: number })?.status ?? ''}`;
  if (/jwt|401|PGRST30|expired|invalid.*token|not authenticated/i.test(m)) return new SyncError('auth', MSG.auth);
  return new SyncError('server', `${MSG.server} (${((e as { message?: string })?.message ?? String(e)).slice(0, 120)})`);
}

/**
 * Optionale geräteübergreifende Synchronisation über Supabase.
 * Benötigte Tabelle (einmalig im Supabase-SQL-Editor ausführen) – siehe SUPABASE_SQL.
 * Strategie: ein JSON-Dokument pro Nutzer; Zusammenführen pro Datensatz (IDs, Löschmarkierungen) + bedingtes Schreiben.
 */
export const SUPABASE_SQL = `create table if not exists public.app_state (
  user_id uuid primary key references auth.users on delete cascade,
  data jsonb not null,
  updated_at bigint not null
);
alter table public.app_state enable row level security;
drop policy if exists "own state" on public.app_state;
create policy "own state" on public.app_state
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- „Auf allen Geräten löschen“ serverseitig absichern: Uploads mit älterer Datengeneration
-- (veraltetes Gerät, auch ältere App-Version) werden abgewiesen. Mehrfach ausführbar.
create or replace function public.app_state_generation_guard() returns trigger
language plpgsql as $$
begin
  if coalesce((new.data->>'generation')::int, 0) < coalesce((old.data->>'generation')::int, 0) then
    raise exception 'stale_generation' using errcode = 'P0001',
      hint = 'Daten wurden auf einem anderen Gerät gelöscht';
  end if;
  return new;
end $$;
drop trigger if exists app_state_generation_guard on public.app_state;
create trigger app_state_generation_guard before update on public.app_state
  for each row execute function public.app_state_generation_guard();`;

let client: SupabaseClient | null = null;
let clientKey = '';

export async function getClient(): Promise<SupabaseClient | null> {
  const { url, anonKey } = useStore.getState().settings.supabase;
  if (!url || !anonKey) return null;
  const key = url + anonKey;
  if (client && clientKey === key) return client;
  const { createClient } = await import('@supabase/supabase-js');
  client = createClient(url, anonKey, { auth: { persistSession: true, storageKey: 'stimulus-auth' } });
  clientKey = key;
  return client;
}

export async function currentUser() {
  const c = await getClient();
  if (!c) return null;
  const { data } = await c.auth.getUser();
  return data.user ?? null;
}

/**
 * Angemeldeter Nutzer – oder eine eingeordnete Fehlerart: offline (Netz), Anmeldung abgelaufen (dieses Gerät war
 * angemeldet, die Sitzung gilt nicht mehr) bzw. nie angemeldet.
 */
async function requireUser() {
  const c = await getClient();
  if (!c) throw new SyncError('notSignedIn', MSG.notSignedIn);
  let res: Awaited<ReturnType<typeof c.auth.getUser>>;
  try {
    res = await c.auth.getUser();
  } catch (e) {
    throw classify(e);
  }
  if (res.data.user) return { c, user: res.data.user };
  if (isNetwork(res.error)) throw new SyncError('offline', MSG.offline);
  if (ls.get(LS_USER)) throw new SyncError('auth', MSG.auth);
  throw new SyncError('notSignedIn', MSG.notSignedIn);
}

export async function signIn(email: string, password: string, register = false) {
  const c = await getClient();
  if (!c) throw new Error('Supabase-URL und Anon-Key fehlen.');
  const res = register ? await c.auth.signUp({ email, password }) : await c.auth.signInWithPassword({ email, password });
  if (res.error) throw new Error(res.error.message);
  return res.data.user;
}

export async function signOut() {
  const c = await getClient();
  await c?.auth.signOut();
  reportSync('off');
}

function payload(): AppData {
  const d = exportData();
  return { ...d, timer: null };
}

// ───── Gerätebezogener Sync-Zustand (nicht Teil der synchronisierten Daten) ─────
const LS_USER = 'stimulus-sync-user';
const LS_SYNCED = 'stimulus-synced-at';
const ls = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
  del: (k: string) => {
    try {
      localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  },
};

/** lokale Daten gehören zu einem anderen Konto? Dann nie automatisch zusammenführen (Nutzertrennung) */
function otherAccount(userId: string): boolean {
  const last = ls.get(LS_USER);
  return !!last && last !== userId;
}

/** lokale Änderungen noch nicht hochgeladen? */
export function syncPending(): boolean {
  return useStore.getState().updatedAt > Number(ls.get(LS_SYNCED) ?? 0);
}

function applyLocal(merged: AppData) {
  // replaceAll setzt updatedAt neu – auf den zusammengeführten Stand zurücksetzen, um Ping-Pong zu vermeiden
  const keepTimer = useStore.getState().timer;
  useStore.getState().replaceAll(merged);
  useStore.setState({ updatedAt: merged.updatedAt, timer: keepTimer });
}

/**
 * Zusammenführen und hochladen (Lesen → pro Datensatz zusammenführen → bedingt schreiben).
 * Der Upload gelingt nur, wenn der Serverstand seit dem Lesen unverändert ist (optimistische Sperre über updated_at);
 * sonst wird mit dem neuen Serverstand erneut zusammengeführt. So überschreibt kein Gerät die Einträge eines anderen.
 */
export async function syncNow(opts: { allowOtherAccount?: boolean } = {}): Promise<'synced' | 'uploaded' | 'downloaded' | 'unchanged'> {
  if (useStore.getState().demoMode) throw new Error('Im Beispielmodus ist der Abgleich pausiert.');
  reportSync('syncing');
  try {
    const r = await syncOnce(opts);
    reportSync('ok');
    return r;
  } catch (e) {
    const err = classify(e);
    reportSync(err.kind === 'offline' ? 'offline' : err.kind === 'auth' ? 'auth' : err.kind === 'notSignedIn' ? 'off' : 'error', err.message);
    throw err;
  }
}

async function syncOnce(opts: { allowOtherAccount?: boolean }): Promise<'synced' | 'uploaded' | 'downloaded' | 'unchanged'> {
  const { c, user } = await requireUser();
  if (!opts.allowOtherAccount && otherAccount(user.id)) throw new SyncError('account', MSG.account);
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: row, error } = await c.from('app_state').select('data, updated_at').eq('user_id', user.id).maybeSingle();
    if (error) throw classify(error);
    const local = payload();
    if (!row) {
      const { error: e2 } = await c.from('app_state').insert({ user_id: user.id, data: local, updated_at: local.updatedAt });
      if (e2) {
        if (/duplicate|conflict/i.test(e2.message)) continue; // anderes Gerät war schneller → neu lesen
        throw classify(e2);
      }
      ls.set(LS_USER, user.id);
      ls.set(LS_SYNCED, String(local.updatedAt));
      return 'uploaded';
    }
    if (!row.data || typeof row.data !== 'object' || !Array.isArray((row.data as AppData).sessions)) throw new SyncError('server', `${MSG.server} (Serverdaten unlesbar)`);
    const remote = migrate(row.data as AppData);
    const lg = local.generation ?? 0;
    const rg = remote.generation ?? 0;
    if (rg > lg) {
      // Auf einem anderen Gerät wurden alle Daten gelöscht (neuere Datengeneration). Den Stand dieses Geräts NICHT
      // hochladen (sonst kämen die gelöschten Inhalte zurück), sondern lokal zurücklegen – exportierbar, nicht verloren.
      const hadData = local.sessions.length + local.body.length + Object.keys(local.nutrition).length > 0;
      if (hadData) {
        await stashLocal(JSON.stringify({ app: 'stimulus', exportedAt: new Date().toISOString(), data: local }));
        useSaveStatus.setState({ wipedElsewhere: { at: Date.now(), sessions: local.sessions.length } });
      }
      applyLocal({ ...remote, settings: { ...remote.settings, supabase: { ...local.settings.supabase } }, updatedAt: row.updated_at });
      ls.set(LS_USER, user.id);
      ls.set(LS_SYNCED, String(row.updated_at));
      return 'downloaded';
    }
    // lokal neuere Generation (Server-Stand stammt von vor einer globalen Löschung) → lokalen Stand verwenden, nicht mischen
    const merged = lg > rg ? structuredClone(local) : syncMerge(local, remote);
    const localChanged = !sameContent(merged, local);
    const remoteChanged = !sameContent(merged, remote);
    if (localChanged) applyLocal(merged);
    if (remoteChanged) {
      // Server-Zeitstempel muss streng steigen (unabhängig von abweichenden Geräteuhren)
      const ts = Math.max(merged.updatedAt, row.updated_at + 1);
      merged.updatedAt = ts;
      const { data: upd, error: e3 } = await c.from('app_state').update({ data: { ...merged, timer: null }, updated_at: ts }).eq('user_id', user.id).eq('updated_at', row.updated_at).select('updated_at');
      // Server lehnt ältere Datengeneration ab (globale Löschung dazwischen) → neu lesen; die Generation wird dann übernommen
      if (e3 && /stale_generation/.test(e3.message ?? '')) continue;
      if (e3) throw classify(e3);
      if (!upd?.length) continue; // zwischenzeitlich geändert → erneut zusammenführen
      if (useStore.getState().updatedAt < ts) useStore.setState({ updatedAt: ts });
    }
    ls.set(LS_USER, user.id);
    ls.set(LS_SYNCED, String(useStore.getState().updatedAt));
    return localChanged && remoteChanged ? 'synced' : remoteChanged ? 'uploaded' : localChanged ? 'downloaded' : 'unchanged';
  }
  throw new SyncError('busy', MSG.busy);
}

// ───── Alle Daten löschen (P1-5) ─────

/** frischer Stand ohne Trainings-/App-Daten; gerätebezogene Zugangsdaten bleiben */
function emptyState(generation: number): AppData {
  const d = defaultData();
  const cur = useStore.getState().settings.supabase;
  d.settings.supabase = { ...cur };
  d.generation = generation;
  return d;
}

/**
 * Option A – nur auf diesem Gerät: lokale Daten und Sicherungsstände vollständig entfernen, Gerät abmelden (Abgleich
 * getrennt). Die Cloud bleibt unverändert; nach einer späteren bewussten Anmeldung können ihre Daten wieder geladen werden.
 */
export async function wipeThisDevice(): Promise<void> {
  try {
    await signOut();
  } catch {
    /* offline: Sitzung wird lokal trotzdem verworfen */
  }
  try {
    localStorage.removeItem('stimulus-auth');
  } catch {
    /* ignore */
  }
  ls.del(LS_USER);
  ls.del(LS_SYNCED);
  await clearLocalCopies();
  useStore.getState().replaceAll(emptyState(useStore.getState().generation ?? 0));
  useSaveStatus.setState({ wipedElsewhere: null });
  reportSync('off');
}

/**
 * Option B – auf allen Geräten: neue Datengeneration mit leerem Stand auf den Server schreiben, das Ergebnis durch erneutes
 * Lesen prüfen und erst dann lokal löschen. Geräte mit älterer Generation laden ihren Stand danach nicht mehr hoch.
 * Zusätzlich Löschmarken für alle bisherigen Einträge – schützt auch gegen noch nicht aktualisierte App-Versionen.
 * Das Benutzerkonto selbst bleibt bestehen.
 */
export async function wipeEverywhere(): Promise<{ generation: number; verified: true }> {
  if (useStore.getState().demoMode) throw new Error('Im Beispielmodus nicht möglich – bitte zuerst beenden.');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new SyncError('offline', 'Keine Verbindung – auf allen Geräten löschen ist nur online möglich. Es wurde nichts gelöscht.');
  const { c, user } = await requireUser();
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: row, error } = await c.from('app_state').select('data, updated_at').eq('user_id', user.id).maybeSingle();
    if (error) throw classify(error);
    const local = payload();
    const remote = row?.data ? migrate(row.data as AppData) : null;
    const generation = Math.max(local.generation ?? 0, remote?.generation ?? 0) + 1;
    const fresh = emptyState(generation);
    // Löschmarken für alles Bisherige (beider Stände) – ältere App-Versionen ohne Generation respektieren sie
    const ids = [local, remote].filter((x): x is AppData => !!x).flatMap((x) => [
      ...x.sessions.map((y) => y.id),
      ...x.body.map((y) => y.id),
      ...(x.activities ?? []).map((y) => y.id),
      ...(x.trips ?? []).map((y) => y.id),
      ...(x.foods ?? []).map((y) => y.id),
      ...Object.values(x.nutrition).flatMap((n) => n.entries.map((e) => e.id)),
    ]);
    const now = Date.now();
    fresh.deleted = Object.fromEntries(ids.map((id) => [id, now]));
    // jede Einstellung / jeder Eintrag (bisherige beider Stände und die neuen Standardwerte) gilt ab jetzt als bewusst
    // zurückgesetzt – sonst brächte ein Gerät mit älterer App-Version seine Einstellungen zurück (Zeitpunkte, Befund N3)
    const keys = new Set([...[local, remote].flatMap((x) => (x ? [...Object.keys(x.fieldAt ?? {}), ...fieldKeys(x)] : [])), ...fieldKeys(fresh)]);
    fresh.fieldAt = Object.fromEntries([...keys].sort().map((k) => [k, Math.max(now, (local.fieldAt?.[k] ?? 0) + 1, (remote?.fieldAt?.[k] ?? 0) + 1)]));
    const ts = Math.max(now, (row?.updated_at ?? 0) + 1);
    fresh.updatedAt = ts;
    const body = { ...fresh, timer: null, settings: { ...fresh.settings, supabase: { url: '', anonKey: '', autoSync: false } } };
    if (!row) {
      const { error: e2 } = await c.from('app_state').insert({ user_id: user.id, data: body, updated_at: ts });
      if (e2) {
        if (/duplicate|conflict/i.test(e2.message)) continue;
        throw classify(e2);
      }
    } else {
      const { data: upd, error: e3 } = await c.from('app_state').update({ data: body, updated_at: ts }).eq('user_id', user.id).eq('updated_at', row.updated_at).select('updated_at');
      if (e3) throw classify(e3);
      if (!upd?.length) continue;
    }
    // Erfolg auf dem Server prüfen – erst dann lokal löschen
    const { data: check, error: e4 } = await c.from('app_state').select('data, updated_at').eq('user_id', user.id).maybeSingle();
    if (e4) throw classify(e4);
    const cd = check?.data as AppData | undefined;
    if (!cd || cd.generation !== generation || cd.sessions.length) throw new SyncError('server', 'Löschung auf dem Server konnte nicht bestätigt werden. Lokal wurde nichts gelöscht.');
    await clearLocalCopies();
    useStore.getState().replaceAll({ ...fresh, updatedAt: ts });
    useStore.setState({ updatedAt: ts });
    ls.set(LS_USER, user.id);
    ls.set(LS_SYNCED, String(ts));
    reportSync('ok');
    return { generation, verified: true };
  }
  throw new SyncError('busy', MSG.busy);
}

/** Manuell: lokalen Stand hochladen (führt trotzdem pro Datensatz zusammen – nichts geht verloren) */
export async function pushState(): Promise<number> {
  await syncNow({ allowOtherAccount: true });
  return useStore.getState().updatedAt;
}

/**
 * Manuell: Serverstand holen. Standard = zusammenführen; force = Serverstand ersetzt die lokalen Daten
 * (z. B. neues Gerät oder bewusst anderes Konto).
 */
export async function pullState(force = false): Promise<'updated' | 'local-newer' | 'empty'> {
  if (useStore.getState().demoMode) throw new Error('Im Beispielmodus ist der Abgleich pausiert.');
  if (force) {
    const { c, user } = await requireUser();
    const { data, error } = await c.from('app_state').select('data, updated_at').eq('user_id', user.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return 'empty';
    applyLocal({ ...migrate(data.data as AppData), updatedAt: data.updated_at });
    ls.set(LS_USER, user.id);
    ls.set(LS_SYNCED, String(data.updated_at));
    return 'updated';
  }
  const r = await syncNow({ allowOtherAccount: true });
  return r === 'unchanged' || r === 'uploaded' ? 'local-newer' : 'updated';
}

/**
 * Automatischer Sync: beim Start, 4 s nach jeder Änderung, beim Zurückkehren in die App, wenn das Netz wieder da ist
 * und – solange etwas aussteht – mit wachsendem Abstand (30 s … 10 min). Offline gehen keine Daten verloren: sie
 * liegen lokal (IndexedDB) und werden beim nächsten erfolgreichen Versuch zusammengeführt.
 */
export function useSupabaseAutoSync() {
  const enabled = useStore((s) => !s.demoMode && s.settings.supabase.autoSync && !!s.settings.supabase.url && !!s.settings.supabase.anonKey);
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let backoff = 30_000;
    let running = false;
    let cancelled = false;
    const run = async () => {
      if (cancelled || running) return;
      // nur die schreibende Instanz gleicht ab (mehrere Tabs, P1-1)
      if (useSaveStatus.getState().readOnly) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        reportSync('offline', MSG.offline); // Abgleich folgt beim Ereignis „online“
        return;
      }
      running = true;
      try {
        await syncNow();
        backoff = 30_000;
        clearTimeout(retry);
      } catch (e) {
        const kind = (e as SyncError).kind;
        clearTimeout(retry);
        // nicht angemeldet / Anmeldung abgelaufen / anderes Konto: nicht wiederholt anfragen (erst nach neuer Anmeldung
        // bzw. beim Zurückkehren in die App); offline / Serverfehler: mit wachsendem Abstand erneut
        if (kind !== 'notSignedIn' && kind !== 'auth' && kind !== 'account') {
          retry = setTimeout(run, backoff);
          backoff = Math.min(backoff * 2, 10 * 60_000);
        }
      } finally {
        running = false;
      }
    };
    void run();
    let last = useStore.getState().updatedAt;
    const unsub = useStore.subscribe((s) => {
      if (cancelled || s.updatedAt === last) return;
      last = s.updatedAt;
      clearTimeout(timer);
      timer = setTimeout(run, 4000);
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    const onOnline = () => void run();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(retry);
      unsub();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [enabled]);
}
