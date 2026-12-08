import type { Activity, AppData, Trip, TripGear } from '../lib/types';
import { dateKey } from '../lib/utils';

export const TRIP_GEAR: Record<TripGear, { label: string; short: string; emoji: string; hint: string }> = {
  gym: { label: 'Normales Studio', short: 'Studio', emoji: '🏋️', hint: 'Plan wie gewohnt' },
  otherGym: { label: 'Anderes Studio', short: 'anderes Studio', emoji: '🏢', hint: 'Geräteübungen, Gewichte nur als Richtwert – zählt nicht für deine Gewichtsempfehlung' },
  dumbbells: { label: 'Kurzhanteln', short: 'Kurzhanteln', emoji: '🏨', hint: 'Übungen mit Kurzhanteln und Körpergewicht' },
  none: { label: 'Ohne Geräte', short: 'ohne Geräte', emoji: '🎒', hint: 'nur Körpergewichtsübungen' },
};

/** Reise an diesem Tag (bei Überschneidung die zuletzt begonnene) */
export function tripOn(data: Pick<AppData, 'trips'>, date: string): Trip | undefined {
  return (data.trips ?? []).filter((t) => t.from <= date && date <= t.to).sort((a, b) => (a.from < b.from ? 1 : -1))[0];
}

/** Trainingsart ohne Studio für den Planer: 'weights' = Kurzhanteln, 'bw' = Körpergewicht */
export function tripHomeMode(t: Trip | undefined): 'weights' | 'bw' | undefined {
  return t?.gear === 'dumbbells' ? 'weights' : t?.gear === 'none' ? 'bw' : undefined;
}

/**
 * Zählt eine Aktivität (für Erholung/Planung)? Absolvierte immer; geplante nur, solange ihr Tag noch kommt (bzw. heute ist).
 * Ein geplanter Termin in der Vergangenheit, der nicht bestätigt wurde, zählt nicht – er hat evtl. nicht stattgefunden.
 */
export function activityCounts(a: Activity, today = dateKey()): boolean {
  return !a.planned || a.date >= today;
}

/** geplante Termine, deren Tag vorbei ist (oder heute) und die noch bestätigt werden sollten */
export function pendingConfirm(data: Pick<AppData, 'activities'>, today = dateKey()): Activity[] {
  return (data.activities ?? []).filter((a) => a.planned && a.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1));
}

const fmt = (k: string) => `${Number(k.slice(8))}.${Number(k.slice(5, 7))}.`;
export const tripRange = (t: Trip) => (t.from === t.to ? fmt(t.from) : `${fmt(t.from)}–${fmt(t.to)}`);
