import type { AnimPattern, Exercise, Joint, MuscleId } from '../lib/types';

/** Beschwerde-Bereiche (Gelenke und Körperregionen) */
export const JOINT_LABEL: Record<Joint, string> = {
  neck: 'Nacken',
  shoulder: 'Schulter',
  chest: 'Brust',
  upperBack: 'Oberer Rücken',
  lowerBack: 'Unterer Rücken',
  abs: 'Bauch',
  upperArm: 'Oberarm',
  elbow: 'Ellbogen',
  forearm: 'Unterarm',
  wrist: 'Handgelenk',
  hip: 'Hüfte/Leiste',
  glutes: 'Gesäß',
  thigh: 'Oberschenkel',
  knee: 'Knie',
  calf: 'Wade',
  ankle: 'Sprunggelenk/Fuß',
};

/** Gruppen für die Auswahl im Check-in (Tipp auf die Gruppe wählt alle Bereiche darin) */
export const JOINT_GROUPS: { label: string; items: Joint[] }[] = [
  { label: 'Oberkörper', items: ['neck', 'shoulder', 'chest', 'upperBack', 'lowerBack', 'abs'] },
  { label: 'Arme', items: ['upperArm', 'elbow', 'forearm', 'wrist'] },
  { label: 'Beine', items: ['hip', 'glutes', 'thigh', 'knee', 'calf', 'ankle'] },
];

/** Welche Gelenke/Bereiche eine Bewegung typischerweise stark belastet (praktische Zuordnung, keine Messung) */
const BY_PATTERN: Partial<Record<AnimPattern, Joint[]>> = {
  curl: ['elbow', 'wrist'],
  preacher: ['elbow', 'wrist'],
  bayesian: ['elbow', 'shoulder'],
  overheadExt: ['elbow', 'shoulder'],
  pushdown: ['elbow'],
  dip: ['shoulder', 'elbow', 'wrist'],
  chestPress: ['shoulder', 'wrist'],
  inclinePress: ['shoulder', 'wrist'],
  fly: ['shoulder'],
  shoulderPress: ['shoulder', 'elbow', 'neck'],
  lateralRaise: ['shoulder', 'neck'],
  reverseFly: ['shoulder'],
  pulldown: ['shoulder', 'elbow'],
  row: ['elbow'],
  cableRow: ['elbow', 'lowerBack'],
  legPress: ['knee', 'hip', 'lowerBack'],
  legExtension: ['knee'],
  legCurl: ['knee'],
  rdl: ['lowerBack', 'hip'],
  calfRaise: ['ankle'],
  cableCrunch: ['lowerBack'],
  abMachine: ['lowerBack'],
};

/** Muskel → Körperbereich (Schultermuskeln laufen über das Schultergelenk, s. u.) */
const BY_MUSCLE: Record<MuscleId, Joint> = {
  chest: 'chest',
  lats: 'upperBack',
  upperBack: 'upperBack',
  frontDelts: 'shoulder',
  sideDelts: 'shoulder',
  rearDelts: 'shoulder',
  biceps: 'upperArm',
  triceps: 'upperArm',
  forearms: 'forearm',
  abs: 'abs',
  quads: 'thigh',
  hamstrings: 'thigh',
  glutes: 'glutes',
  calves: 'calf',
};
const DELTS = new Set<MuscleId>(['frontDelts', 'sideDelts', 'rearDelts']);

/**
 * Belastete Bereiche einer Übung: Gelenke aus dem Bewegungsmuster + Muskeln, die mindestens indirekt (≥ 0,5) arbeiten.
 * Schultermuskeln zählen erst ab direkter Arbeit (1) – sonst fiele bei Schulterbeschwerden z. B. jedes Rudern weg.
 */
export function exerciseJoints(ex: Pick<Exercise, 'pattern'> & Partial<Pick<Exercise, 'muscles'>>): Joint[] {
  const out = new Set<Joint>(BY_PATTERN[ex.pattern] ?? []);
  for (const [m, v] of Object.entries(ex.muscles ?? {}) as [MuscleId, number][]) if (v >= (DELTS.has(m) ? 1 : 0.5) && BY_MUSCLE[m]) out.add(BY_MUSCLE[m]);
  return [...out];
}

export function painConflict(ex: Pick<Exercise, 'pattern'> & Partial<Pick<Exercise, 'muscles'>>, pain: Joint[] | undefined): Joint[] {
  if (!pain?.length) return [];
  return exerciseJoints(ex).filter((j) => pain.includes(j));
}
