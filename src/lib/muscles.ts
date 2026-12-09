import type { MuscleId, PriorityGroup } from './types';

export interface MuscleMeta {
  id: MuscleId;
  label: string;
  short: string;
  group: PriorityGroup | null;
  /** Zeitkonstante der geschätzten Ermüdungsabnahme in Stunden (Heuristik) */
  tau: number;
  /** Basis-Wochenvolumen (fraktionale Sätze) bei ~3 Einheiten/Woche, vor Prioritätsfaktor */
  baseTarget: number;
  /** Max. sinnvolle fraktionale Sätze pro Einheit */
  sessionCap: number;
  /** Wird nicht direkt trainiert, nur indirekt mitgezählt */
  indirectOnly?: boolean;
}

export const MUSCLES: MuscleMeta[] = [
  { id: 'biceps', label: 'Bizeps', short: 'Bizeps', group: 'biceps', tau: 34, baseTarget: 12, sessionCap: 9 },
  { id: 'triceps', label: 'Trizeps', short: 'Trizeps', group: 'triceps', tau: 36, baseTarget: 12, sessionCap: 9 },
  { id: 'sideDelts', label: 'Seitliche Schulter', short: 'Seitl. Schulter', group: 'sideDelts', tau: 30, baseTarget: 12, sessionCap: 9 },
  { id: 'chest', label: 'Brust', short: 'Brust', group: 'chest', tau: 40, baseTarget: 12, sessionCap: 8 },
  { id: 'lats', label: 'Latissimus', short: 'Lat', group: 'back', tau: 40, baseTarget: 10, sessionCap: 7 },
  { id: 'upperBack', label: 'Oberer Rücken', short: 'Ob. Rücken', group: 'back', tau: 38, baseTarget: 10, sessionCap: 7 },
  { id: 'rearDelts', label: 'Hintere Schulter', short: 'Hint. Schulter', group: 'rearDelts', tau: 30, baseTarget: 8, sessionCap: 6 },
  { id: 'quads', label: 'Quadrizeps', short: 'Quads', group: 'legs', tau: 50, baseTarget: 10, sessionCap: 7 },
  { id: 'hamstrings', label: 'Beinbeuger', short: 'Beinbeuger', group: 'legs', tau: 50, baseTarget: 8, sessionCap: 6 },
  { id: 'glutes', label: 'Gesäß', short: 'Gesäß', group: 'legs', tau: 46, baseTarget: 4, sessionCap: 5 },
  { id: 'abs', label: 'Bauch', short: 'Bauch', group: 'absCalves', tau: 28, baseTarget: 6, sessionCap: 4 },
  { id: 'calves', label: 'Waden', short: 'Waden', group: 'absCalves', tau: 30, baseTarget: 6, sessionCap: 4 },
  { id: 'frontDelts', label: 'Vordere Schulter', short: 'Vord. Schulter', group: null, tau: 34, baseTarget: 4, sessionCap: 3, indirectOnly: true },
  { id: 'forearms', label: 'Unterarme', short: 'Unterarme', group: null, tau: 28, baseTarget: 2, sessionCap: 2, indirectOnly: true },
];

export const MUSCLE: Record<MuscleId, MuscleMeta> = Object.fromEntries(MUSCLES.map((m) => [m.id, m])) as Record<
  MuscleId,
  MuscleMeta
>;

export const MUSCLE_IDS = MUSCLES.map((m) => m.id);

export const GROUP_LABEL: Record<PriorityGroup, string> = {
  biceps: 'Bizeps',
  triceps: 'Trizeps',
  sideDelts: 'Seitliche Schulter',
  chest: 'Brust',
  back: 'Rücken',
  rearDelts: 'Hintere Schulter',
  legs: 'Beine',
  absCalves: 'Bauch & Waden',
};

export const DEFAULT_PRIORITIES: PriorityGroup[] = [
  'biceps',
  'triceps',
  'sideDelts',
  'chest',
  'back',
  'rearDelts',
  'legs',
  'absCalves',
];

/**
 * Prioritäten: Reihenfolge + optional „gleich wichtig wie darüber“ (priorityTies).
 * Gleich wichtige Gruppen teilen sich einen Rang = Mittelwert ihrer Positionen. Dadurch bleibt das Gesamtvolumen gleich,
 * egal ob man eine strenge Reihenfolge oder Gleichstände wählt; nur die Verteilung ändert sich.
 */
export type PrioInput = PriorityGroup[] | { priorities: PriorityGroup[]; priorityTies?: PriorityGroup[] };

const prioList = (p: PrioInput) => (Array.isArray(p) ? p : p.priorities);
const prioTies = (p: PrioInput) => new Set(Array.isArray(p) ? [] : p.priorityTies ?? []);

/** Block (Start, Ende) gleich wichtiger Gruppen um Position i */
function block(i: number, list: PriorityGroup[], ties: Set<PriorityGroup>): [number, number] {
  let a = i;
  while (a > 0 && ties.has(list[a])) a--;
  let b = i;
  while (b + 1 < list.length && ties.has(list[b + 1])) b++;
  return [a, b];
}

/** effektiver Rang (0 = wichtigste; Gleichstand = mittlere Position des Blocks) */
export function groupRank(group: PriorityGroup | null, p: PrioInput): number {
  const list = prioList(p);
  if (!group) return list.length + 1;
  const i = list.indexOf(group);
  if (i < 0) return list.length;
  const [a, b] = block(i, list, prioTies(p));
  return (a + b) / 2;
}

/** Platz für die Anzeige („Priorität 2“): Gleichstände teilen sich denselben Platz */
export function prioPlace(group: PriorityGroup | null, p: PrioInput): number | null {
  const list = prioList(p);
  if (!group) return null;
  const i = list.indexOf(group);
  if (i < 0) return null;
  const ties = prioTies(p);
  let place = 1;
  for (let k = 1; k <= i; k++) if (!ties.has(list[k])) place++;
  return place;
}

/** alle Gruppen gleich wichtig? */
export function allEqualPriority(p: PrioInput): boolean {
  const list = prioList(p);
  const ties = prioTies(p);
  return list.slice(1).every((g) => ties.has(g));
}

/** gehört zu den wichtigsten Gruppen (Rang < 1,5) – bei lauter Gleichständen niemand */
export function isTopPriority(group: PriorityGroup | null, p: PrioInput): boolean {
  if (!group || allEqualPriority(p)) return false;
  return groupRank(group, p) < 1.5;
}

/**
 * Gruppe eine Stufe höher/niedriger: aus einem Gleichstand heraus wird sie zur eigenen Stufe direkt über/unter dem Block,
 * sonst springt sie über die benachbarte Stufe. Übrige Gleichstände bleiben erhalten.
 */
export function movePriority(p: { priorities: PriorityGroup[]; priorityTies?: PriorityGroup[] }, g: PriorityGroup, dir: -1 | 1): { priorities: PriorityGroup[]; priorityTies: PriorityGroup[] } {
  const list = [...p.priorities];
  const ties = new Set(p.priorityTies ?? []);
  const i = list.indexOf(g);
  if (i < 0) return { priorities: list, priorityTies: [...ties] };
  const [a, b] = block(i, list, ties);
  // g verlässt seinen Block: war g der Blockanfang, wird der Nachfolger im Block zum neuen Anfang
  if (a === i && b > i) ties.delete(list[i + 1]);
  ties.delete(g);
  list.splice(i, 1);
  let to: number;
  if (dir < 0) {
    if (a < i) to = a; // direkt über den eigenen Block
    else {
      if (a === 0) return { priorities: p.priorities, priorityTies: p.priorityTies ?? [] };
      const [pa] = block(a - 1, list, ties);
      to = pa;
    }
  } else {
    const bb = b - 1; // Index des Blockendes nach dem Entfernen
    if (b > i) to = bb + 1; // direkt unter den eigenen Block
    else {
      if (i >= list.length) return { priorities: p.priorities, priorityTies: p.priorityTies ?? [] };
      const [, nb] = block(i, list, ties);
      to = nb + 1;
    }
  }
  list.splice(to, 0, g);
  // Gruppe direkt unter g war bisher evtl. „gleich wie darüber“ → bleibt bei ihrem eigenen Block
  if (to + 1 < list.length && ties.has(list[to + 1]) && (to === 0 || !ties.has(g))) {
    // Nachfolger gehörte zum Block oberhalb von g → wird Anfang einer eigenen Stufe
    ties.delete(list[to + 1]);
    // und der Rest des alten Blocks bleibt mit ihm verbunden (ties der folgenden Mitglieder unverändert)
  }
  return { priorities: list, priorityTies: list.filter((x) => ties.has(x)) };
}

/** Bezeichnung der wichtigsten Stufe, z. B. „Bizeps, Trizeps“ */
export function topGroupsLabel(p: PrioInput): string {
  const list = prioList(p);
  if (!list.length) return '';
  const [, b] = block(0, list, prioTies(p));
  // strenge Reihenfolge: die ersten zwei; Gleichstand oben: die gleich wichtigen (max. 3)
  const n = b === 0 ? Math.min(2, list.length) : Math.min(b + 1, 3);
  return list.slice(0, n).map((g) => GROUP_LABEL[g]).join(', ');
}

/** „Priorität 2“ – leer, wenn alle Gruppen gleich wichtig sind */
export function prioText(group: PriorityGroup | null, p: PrioInput): string {
  if (!group || allEqualPriority(p)) return '';
  const n = prioPlace(group, p);
  return n ? `Priorität ${n}` : '';
}

/** Prioritätsgewicht 1.0 (Rang 1) bis ~0.5 (Rang 8); nur-indirekte Muskeln 0.3 */
export function priorityWeight(m: MuscleId, priorities: PrioInput): number {
  const meta = MUSCLE[m];
  if (meta.indirectOnly) return 0.3;
  return Math.max(0.45, 1 - groupRank(meta.group, priorities) * 0.07);
}

/** Frequenzabhängiger Skalierungsfaktor: realistisches Volumen bei 1, 2 oder 3 Einheiten/Woche */
export interface FreqFactors {
  freqFactor1?: number;
  freqFactor2?: number;
}
/** Modellannahme (keine Studienwerte): Standard 0,55 bei 1×, 0,8 bei 2× – im Profil einstellbar */
/** Obergrenze pro Muskel und Einheit (Modellregel; Faktor für Simulationen veränderbar) */
export const CAP_TUNING = { mult: 1 };
export function sessionCapOf(m: MuscleId): number {
  return MUSCLE[m].sessionCap * CAP_TUNING.mult;
}

export function frequencyFactor(sessionsPerWeek: number, f: FreqFactors = {}): number {
  const f1 = f.freqFactor1 ?? 0.55;
  const f2 = f.freqFactor2 ?? 0.8;
  // Zwischenwerte (z. B. 1,5 = 1 fester + 1 vorläufiger Termin) linear dazwischen
  if (sessionsPerWeek <= 1) return f1;
  if (sessionsPerWeek < 2) return f1 + (f2 - f1) * (sessionsPerWeek - 1);
  if (sessionsPerWeek < 3) return f2 + (1 - f2) * (sessionsPerWeek - 2);
  return 1;
}

/** Wöchentliches Zielvolumen (fraktionale Sätze, rollierende 7 Tage) */
export function weeklyTarget(m: MuscleId, priorities: PrioInput, sessionsPerWeek: number, f: FreqFactors = {}): number {
  const meta = MUSCLE[m];
  if (meta.indirectOnly) return meta.baseTarget;
  const rank = groupRank(meta.group, priorities);
  const prioMult = 1.15 - rank * 0.05;
  return Math.round(meta.baseTarget * prioMult * frequencyFactor(sessionsPerWeek, f) * 2) / 2;
}

/** Ab diesem Anteil gilt ein Wochenziel in allen Ansichten als erreicht (Heute, Muskelanalyse, Wochenrückblick, Aufgaben) */
export const TARGET_REACHED = 0.9;
export const isReached = (done: number, target: number) => target <= 0 || done >= target * TARGET_REACHED;

/** Mindestdosis über 14 Tage, damit kein Muskel dauerhaft vernachlässigt wird */
export function minDose14(m: MuscleId, priorities: PrioInput, sessionsPerWeek: number, f: FreqFactors = {}): number {
  return Math.round(weeklyTarget(m, priorities, sessionsPerWeek, f) * 0.7 * 2) / 2;
}

export const RECOVERY_COLORS = {
  gray: 'rgb(var(--rec-gray))',
  green: 'rgb(var(--rec-green))',
  yellow: 'rgb(var(--rec-yellow))',
  orange: 'rgb(var(--rec-orange))',
  red: 'rgb(var(--rec-red))',
} as const;

export type RecoveryColor = keyof typeof RECOVERY_COLORS;

export const RECOVERY_LABEL: Record<RecoveryColor, string> = {
  gray: 'Länger nicht trainiert',
  green: 'Erholt',
  yellow: 'Fast erholt',
  orange: 'Noch belastet – weniger Sätze',
  red: 'Frisch belastet – eher pausieren',
};
