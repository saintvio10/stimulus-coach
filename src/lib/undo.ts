import { useStore } from './store';
import { useToast } from './hooks';
import type { AppData } from './types';
import { haptic } from './gestures';

type Slice = 'sessions' | 'nutrition' | 'foods' | 'exercises' | 'deleted' | 'timer' | 'trash';

/**
 * Sofort ausführen statt nachfragen – 5 Sekunden lang lässt sich alles mit „Rückgängig“ zurückholen.
 * Gesichert werden nur die betroffenen Bereiche (z. B. Trainings), alles andere bleibt unangetastet.
 */
export function withUndo(message: string, slices: Slice[], action: () => void) {
  // Löschvermerke (für den Abgleich) immer mitsichern, sonst würde ein Gerätesync das Zurückgeholte wieder löschen
  if (!slices.includes('deleted')) slices = [...slices, 'deleted'];
  if (slices.includes('sessions') && !slices.includes('trash')) slices = [...slices, 'trash'];
  const st = useStore.getState() as unknown as AppData;
  const snap = Object.fromEntries(slices.map((k) => [k, structuredClone(st[k as keyof AppData])])) as Partial<AppData>;
  action();
  useToast.getState().show(message, {
    action: {
      label: 'Rückgängig',
      run: () => {
        useStore.getState().mutate((d) => {
          for (const k of slices) (d as unknown as Record<string, unknown>)[k] = structuredClone(snap[k as keyof AppData]);
        });
        haptic(10);
      },
    },
  });
}
