import { exportData, MAIN_KEY, migrate, noteRevision, readStoredMain, revOf, setStaleHandler, setWriteGate, useStore } from './store';
import { sameContent, syncMerge } from './merge';
import { useSaveStatus } from './saveStatus';
import type { AppData } from './types';

/**
 * Nur eine schreibende Instanz (P1-1). Mehrere Tabs/Fenster der App hielten je einen eigenen Stand im Arbeitsspeicher und
 * überschrieben sich gegenseitig (Befund T1, auch doppelte Revisionsnummern).
 *
 * Ablauf: Die zuletzt geöffnete bzw. bewusst weiterverwendete Instanz übernimmt die Sperre („Web Locks“, `steal`). Die
 * bisherige Instanz erfährt das sofort, speichert und gleicht nicht mehr ab und zeigt „In einem anderen Tab geöffnet –
 * hier weiterarbeiten“ (lädt neu und übernimmt wieder). Der Browser gibt die Sperre beim Schließen oder Absturz eines Tabs
 * selbst frei – sie kann nicht dauerhaft hängen bleiben; ein eingefrorener Hintergrund-Tab merkt die Übernahme beim
 * Aufwachen. Ohne Web Locks (Safari < 15.4): BroadcastChannel mit derselben Logik; ohne beides keine Sperre (wie bisher).
 * Ein Schreibvorgang, den der alte Tab in den Millisekunden der Übernahme noch absetzt, wird über das storage-Ereignis
 * zusammengeführt statt verloren.
 */
const LOCK = 'stimulus-writer';
const id = Math.random().toString(36).slice(2);
let writer = true;
let started = false;

function becomeReadOnly() {
  if (!writer) return;
  writer = false;
  useSaveStatus.setState({ readOnly: true });
}

/** „Hier weiterarbeiten“: neu laden (aktuellen Stand lesen) und dabei die Sperre übernehmen */
export function continueHere() {
  location.reload();
}

/**
 * Ein Schreibvorgang wurde abgelehnt, weil inzwischen ein anderer Tab neuer geschrieben hat (z. B. dieser Tab war
 * eingefroren, oder es gibt weder Web Locks noch BroadcastChannel): nicht überschreiben, sondern den gespeicherten Stand
 * mit dem eigenen zusammenführen und dann schreiben – so geht in keiner Reihenfolge etwas verloren. Ob diese Instanz
 * danach weiter schreiben darf, entscheidet die Sperre.
 */
let merging = false;
export async function mergeStoredState() {
  if (merging) return;
  merging = true;
  try {
    const stored = await readStoredMain();
    if (!stored) return;
    const merged = syncMerge(exportData(), migrate((JSON.parse(stored) as { state: AppData }).state));
    const keepTimer = useStore.getState().timer;
    useStore.getState().replaceAll(merged);
    useStore.setState({ timer: keepTimer });
  } catch {
    /* unlesbar – eigener Stand bleibt im Speicher, nichts überschrieben */
  } finally {
    merging = false;
  }
}

export function startWriterLock() {
  if (started || typeof window === 'undefined') return;
  started = true;
  setWriteGate(() => writer);
  // Speichern hat erkannt, dass ein anderer Tab inzwischen neuer geschrieben hat: zusammenführen statt überschreiben
  setStaleHandler(mergeStoredState);

  let bc: BroadcastChannel | null = null;
  try {
    bc = new BroadcastChannel(LOCK);
    bc.onmessage = (e) => {
      if (e.data?.t === 'takeover' && e.data.id !== id) becomeReadOnly();
    };
    bc.postMessage({ t: 'takeover', id });
  } catch {
    bc = null;
  }

  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (locks?.request) {
    // Sperre übernehmen und halten, solange diese Instanz lebt; wird sie von einer neueren übernommen, lehnt das
    // Versprechen mit AbortError ab → nur noch lesen. Andere Ablehnungen (SecurityError in Sandbox-iframes oder bei
    // undurchsichtigem Ursprung, fehlende Unterstützung) heißen nur „keine Sperre verfügbar“: weiter schreiben wie ohne Web Locks.
    try {
      locks
        .request(LOCK, { steal: true }, () => new Promise<void>(() => {}))
        .catch((e: unknown) => {
          if ((e as { name?: string })?.name === 'AbortError') becomeReadOnly();
        });
    } catch {
      /* synchron geworfen: wie ohne Web Locks */
    }
  }

  // Revisionsnummern über Instanzen hinweg steigend halten; späten Schreibvorgang einer abgelösten Instanz zusammenführen
  window.addEventListener('storage', (e) => {
    if (e.key !== MAIN_KEY || !e.newValue) return;
    noteRevision(revOf(e.newValue));
    if (!writer) return;
    try {
      const incoming = migrate((JSON.parse(e.newValue) as { state: AppData }).state);
      const current = exportData();
      const merged = syncMerge(current, incoming);
      // nichts Neues (z. B. Rückmeldung des eigenen Schreibens über einen zweiten Tab) → nicht erneut schreiben (kein Hin und Her)
      if (sameContent(merged, current)) return;
      const keepTimer = useStore.getState().timer;
      useStore.getState().replaceAll(merged);
      useStore.setState({ timer: keepTimer });
    } catch {
      /* unlesbar – eigener Stand bleibt */
    }
  });

  // aus dem Zurück-Cache wiederhergestellte Seite: Zustand und Sperre sind nicht mehr verlässlich → neu laden
  window.addEventListener('pageshow', (e) => {
    if ((e as PageTransitionEvent).persisted) location.reload();
  });
}
