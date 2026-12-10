import type { AppData } from '../lib/types';
import { addDays } from '../lib/utils';
import { buildPlan, type PlannedSession } from './planner';

/** Schlanke Kopie eines Tagesplans – damit man später sieht (und nachtragen kann), was an einem Tag geplant war */
export interface PlanLogEntry {
  label: string;
  templateId?: string;
  minutes?: number;
  home?: boolean;
  /** wann der Plan festgehalten wurde */
  at: number;
  exercises: { exerciseId: string; sets: number; recWeight: number | null; repTarget: number; repMin: number; repMax: number; targetRir: number; restSec: number }[];
}

export const PLAN_LOG_DAYS = 45;

export function slimPlan(p: PlannedSession, at = Date.now()): PlanLogEntry {
  return {
    label: p.focus ? `${p.label} · ${p.focus}` : p.label,
    templateId: p.templateId,
    minutes: p.minutes,
    ...(p.home ? { home: true } : {}),
    at,
    exercises: p.exercises.map((e) => ({ exerciseId: e.exerciseId, sets: e.sets, recWeight: e.recWeight, repTarget: e.advice.repTarget, repMin: e.repMin, repMax: e.repMax, targetRir: e.targetRir, restSec: e.restSec })),
  };
}

/** Plan-Protokoll: alte Einträge entfernen */
export function prunePlanLog(log: Record<string, PlanLogEntry>, today: string): Record<string, PlanLogEntry> {
  const from = addDays(today, -PLAN_LOG_DAYS);
  return Object.fromEntries(Object.entries(log).filter(([d]) => d >= from));
}

/**
 * Plan eines vergangenen Tages neu berechnen – so, wie ihn der Planer an jenem Morgen erstellt hätte:
 * nur Trainings bis zum Vortag, gleiche Verfügbarkeiten, Uhrzeit 7 Uhr. War der Tag dort kein Trainingstag
 * (z. B. Ruhetag), wird er testweise als „Zeit“ gerechnet, damit trotzdem ein passender Vorschlag entsteht.
 */
export function reconstructPlan(data: AppData, date: string): PlanLogEntry | null {
  const cutoff = new Date(`${date}T00:00:00`).getTime();
  const at = new Date(`${date}T07:00:00`).getTime();
  const past: AppData = { ...data, sessions: data.sessions.filter((s) => s.status === 'done' && s.startedAt < cutoff) };
  const pick = (d: AppData) => buildPlan(d, at).sessions.find((p) => p.date === date && !p.rest && p.exercises.length);
  try {
    const p = pick(past) ?? pick({ ...past, availability: { ...past.availability, [date]: 'yes' } });
    return p ? slimPlan(p, at) : null;
  } catch {
    return null;
  }
}

/** Was war für diesen Tag geplant? Gespeicherter Plan, sonst neu berechnet */
export function plannedFor(data: AppData, date: string): { plan: PlanLogEntry; source: 'saved' | 'reconstructed' } | null {
  const saved = data.planLog?.[date];
  if (saved && saved.exercises.length) return { plan: saved, source: 'saved' };
  const r = reconstructPlan(data, date);
  return r ? { plan: r, source: 'reconstructed' } : null;
}
