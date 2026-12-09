import { create } from 'zustand';

/**
 * Schnellaktionen am App-Icon (lange drücken): ./?a=train|food|weight#route
 * Die Aktion wird einmal gelesen, aus der Adresse entfernt und von der Zielseite ausgeführt.
 */
export type LaunchAction = 'train' | 'food' | 'weight';

function readAction(): LaunchAction | null {
  try {
    const a = new URLSearchParams(location.search).get('a');
    if (a === 'train' || a === 'food' || a === 'weight') {
      const u = new URL(location.href);
      u.searchParams.delete('a');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
      return a;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export const useLaunch = create<{ action: LaunchAction | null; take: (a: LaunchAction) => boolean }>((set, get) => ({
  action: typeof window !== 'undefined' ? readAction() : null,
  take: (a) => {
    if (get().action !== a) return false;
    set({ action: null });
    return true;
  },
}));
