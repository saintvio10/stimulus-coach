import type { AppData, MuscleId } from '../lib/types';
import { MUSCLE, MUSCLES, isReached } from '../lib/muscles';
import { DAY, dateKey, parseKey, startOfWeek } from '../lib/utils';
import { allEvents } from './activities';
import { computeAllStates } from './fatigue';
import { volumeWindow } from './volumeWindow';
import { exerciseComparison, weekSets } from './sessionStats';

export type QuestId = 'sessions' | 'pr' | 'stronger' | 'muscles';

export interface Quest {
  id: QuestId;
  title: string;
  /** kurze Erklärung / was noch fehlt */
  hint: string;
  progress: number;
  target: number;
  done: boolean;
}

/**
 * Wochen-Aufgaben (Montag–Sonntag): konkrete, erreichbare Ziele, die genau das belohnen, was Muskelaufbau bringt –
 * regelmäßig trainieren, progressiv steigern, genug Volumen je Muskel. Zählt nur Einheiten bis einschließlich `today`.
 */
export function weeklyQuests(data: AppData, targetOf: (m: MuscleId) => number, today = dateKey()): Quest[] {
  const start = startOfWeek(today);
  const wk = weekSets({ ...data, sessions: data.sessions.filter((s) => s.date <= today) }, start);
  const goal = Math.max(1, data.settings.sessionsPerWeek);
  const prs = wk.ss.reduce((a, s) => a + (s.prs?.length ?? 0), 0);
  // stärker als beim letzten Mal (je Übung einmal gezählt)
  const up = new Set<string>();
  for (const s of wk.ss) for (const c of exerciseComparison(s, data.sessions, data.exercises)) if (c.improved) up.add(c.id);
  const strongerTarget = Math.min(3, Math.max(2, goal + 1));
  const muscles = MUSCLES.filter((m) => !m.indirectOnly);
  // Muskel-Volumen wie überall in der App: Sätze der letzten 7 Kalendertage (nicht nur ab Montag) –
  // sonst stünde ein Muskel hier auf „fehlt“, auf der Muskeln-Seite aber schon „im Ziel“.
  const at = today === dateKey() ? Date.now() : parseKey(today).getTime() + DAY - 1;
  const vol = computeAllStates(allEvents({ ...data, sessions: data.sessions.filter((s) => s.date <= today) }, at), at, data.checkIns ?? {});
  const missing = muscles.filter((m) => !isReached(vol[m.id].vol7, targetOf(m.id)));
  const reached = muscles.length - missing.length;
  const q = (id: QuestId, title: string, progress: number, target: number, hint: string): Quest => ({ id, title, hint, progress: Math.min(progress, target), target, done: progress >= target });
  return [
    q('sessions', `${goal}× trainieren`, wk.ss.length, goal, wk.ss.length >= goal ? 'Wochenziel geschafft' : `noch ${goal - wk.ss.length} ${goal - wk.ss.length === 1 ? 'Einheit' : 'Einheiten'}`),
    q('pr', 'Einen neuen Rekord aufstellen', prs, 1, prs ? `${prs} ${prs === 1 ? 'Rekord' : 'Rekorde'} diese Woche` : 'mehr Wdh. oder Gewicht als je zuvor'),
    q('stronger', `${strongerTarget} Übungen stärker als letztes Mal`, up.size, strongerTarget, up.size ? `${up.size} bisher` : 'Satzziel im Training zeigt, was reicht'),
    q(
      'muscles',
      `Alle Muskeln im Wochenziel (${volumeWindow(today).label})`,
      reached,
      muscles.length,
      missing.length ? `fehlt: ${missing.slice(0, 3).map((m) => MUSCLE[m.id].short).join(', ')}${missing.length > 3 ? ` +${missing.length - 3}` : ''}` : 'alle im Ziel',
    ),
  ];
}
