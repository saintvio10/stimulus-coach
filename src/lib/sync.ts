import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { exportData, migrate, useStore } from './store';
import { sameContent, syncMerge } from './merge';
import type { AppData } from './types';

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
create policy "own state" on public.app_state
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);`;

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
  const c = await getClient();
  const user = await currentUser();
  if (!c || !user) throw new Error('Nicht angemeldet.');
  if (!opts.allowOtherAccount && otherAccount(user.id)) throw new Error('Die Daten auf diesem Gerät gehören zu einem anderen Konto – bitte manuell hoch- oder herunterladen.');
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: row, error } = await c.from('app_state').select('data, updated_at').eq('user_id', user.id).maybeSingle();
    if (error) throw new Error(error.message);
    const local = payload();
    if (!row) {
      const { error: e2 } = await c.from('app_state').insert({ user_id: user.id, data: local, updated_at: local.updatedAt });
      if (e2) {
        if (/duplicate|conflict/i.test(e2.message)) continue; // anderes Gerät war schneller → neu lesen
        throw new Error(e2.message);
      }
      ls.set(LS_USER, user.id);
      ls.set(LS_SYNCED, String(local.updatedAt));
      return 'uploaded';
    }
    const remote = migrate(row.data as AppData);
    const merged = syncMerge(local, remote);
    const localChanged = !sameContent(merged, local);
    const remoteChanged = !sameContent(merged, remote);
    if (localChanged) applyLocal(merged);
    if (remoteChanged) {
      // Server-Zeitstempel muss streng steigen (unabhängig von abweichenden Geräteuhren)
      const ts = Math.max(merged.updatedAt, row.updated_at + 1);
      merged.updatedAt = ts;
      const { data: upd, error: e3 } = await c.from('app_state').update({ data: { ...merged, timer: null }, updated_at: ts }).eq('user_id', user.id).eq('updated_at', row.updated_at).select('updated_at');
      if (e3) throw new Error(e3.message);
      if (!upd?.length) continue; // zwischenzeitlich geändert → erneut zusammenführen
      useStore.setState({ updatedAt: ts });
    }
    ls.set(LS_USER, user.id);
    ls.set(LS_SYNCED, String(useStore.getState().updatedAt));
    return localChanged && remoteChanged ? 'synced' : remoteChanged ? 'uploaded' : localChanged ? 'downloaded' : 'unchanged';
  }
  throw new Error('Server-Stand ändert sich gerade laufend – später erneut versuchen.');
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
  const c = await getClient();
  const user = await currentUser();
  if (!c || !user) throw new Error('Nicht angemeldet.');
  if (force) {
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
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      running = true;
      try {
        if (await currentUser()) await syncNow();
        backoff = 30_000;
        clearTimeout(retry);
      } catch {
        // offline / Server nicht erreichbar → später erneut
        clearTimeout(retry);
        retry = setTimeout(run, backoff);
        backoff = Math.min(backoff * 2, 10 * 60_000);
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
