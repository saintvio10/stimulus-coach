import { MUSCLE, MUSCLES } from '../lib/muscles';
import type { AppData, MuscleId, Session, VolumeAdjust } from '../lib/types';
import { addDays, clamp, dateKey, diffDays, e1rm, fmtNum } from '../lib/utils';
import { muscleStrength } from './strength';
import { readinessScore } from './readiness';
import { confirmedRir } from './style';

/**
 * Persönliche Volumenanpassung je Muskel (max. 1× pro Woche):
 * Grundlage sind nur vergleichbare Einheiten (gleiche Übung, gleicher Wdh.-Bereich, gleiches Arbeitsgewicht-Niveau, keine schwachen Tage).
 * – Fortschritt (e1RM ≥ +1,5 % in 4 Wochen) → Volumen bleibt
 * – Stagnation bei guter Erholung → +10 % (max. +30 %)
 * – Leistungsabfall (≤ −2 %) oder häufig starker Muskelkater → −15 % (min. −30 %)
 * Grundlage: abnehmender, aber positiver Volumen-Effekt; individuelle Reaktion variiert.
 */
export function computeVolumeAdjust(data: AppData, now = Date.now()): { map: Partial<Record<MuscleId, VolumeAdjust>>; changes: string[] } {
  const today = dateKey(now);
  const from = addDays(today, -28);
  const done = data.sessions.filter((s) => s.status === 'done');
  const oldest = done.map((s) => s.date).sort()[0];
  const enoughHistory = !!oldest && diffDays(today, oldest) >= 21;
  const exById = new Map(data.exercises.map((e) => [e.id, e]));
  const recent = done.filter((s) => s.date >= from);
  const map: Partial<Record<MuscleId, VolumeAdjust>> = { ...data.volumeAdjust };
  const changes: string[] = [];

  // Muskelkater & Bereitschaft der letzten 14 Tage
  const ciDays = Object.entries(data.checkIns).filter(([d]) => d >= addDays(today, -14));
  const readiness = ciDays.map(([, c]) => readinessScore(c)).filter((x): x is number => x != null);
  const avgReady = readiness.length ? readiness.reduce((a, b) => a + b, 0) / readiness.length : null;

  for (const meta of MUSCLES) {
    if (meta.indirectOnly) continue;
    const m = meta.id;
    const prev = map[m] ?? { factor: 1, updatedOn: '', reason: 'Standard-Volumen', trend: null };
    if (prev.updatedOn && diffDays(today, prev.updatedOn) < 7) continue;

    // Trend der Übungen mit diesem Zielmuskel – nur aus VERGLEICHBAREN Einheiten (Modellregel):
    // • gleiche Übung, gleicher Wiederholungsbereich; Leistung = bester Satz am Arbeitsgewicht (e1RM, RIR nur wenn bestätigt) – Sätze mit
    //   anderem Gewicht (z. B. 12,5 kg × 5 nach 10 kg × 9) zählen nicht; Folgesätze hängen stark von der Pause ab
    // • nach einer bewussten Gewichtskorrektur (Arbeitsgewicht > 5 % niedriger) oder einem anderen Wiederholungsbereich wird
    //   neu gesammelt: der Wechsel zu passenderen Gewichten ist kein Leistungsabfall
    // • schwache Tage (schweres Aufwärmen, Tagesform, Bereitschaft < 45) zählen nicht
    // • erst ab 3 vergleichbaren Einheiten über ≥ 10 Tage je Übung, Änderungen erst ab 4 Messpunkten je Muskel
    // dieselbe Kennzahl wie in der Muskelanalyse: bester Satz am Arbeitsgewicht, gleiches Zeitfenster (src/engine/strength.ts)
    const st = muscleStrength(data, m, now);
    const { resets, count } = st;
    const wsum = st.points;
    if (!enoughHistory || count < 3 || st.best == null) {
      map[m] = {
        ...prev,
        reason:
          prev.factor === 1
            ? resets && enoughHistory
              ? 'Nach Gewichts- oder Bereichswechsel werden erst vergleichbare Einheiten gesammelt (mind. 3 über 10 Tage) – Volumen bleibt'
              : 'Noch zu wenig Daten (mind. 3 vergleichbare Einheiten über 3 Wochen)'
            : prev.reason,
      };
      continue;
    }
    const trend = st.best;
    // Ursachen prüfen, bevor bei Stagnation Volumen ergänzt wird (mehr Sätze helfen nur, wenn Volumen der Engpass ist):
    // • Anstrengung: bestätigter RIR im Schnitt deutlich über dem Ziel → erst näher ans Versagen, nicht mehr Sätze
    // • Regelmäßigkeit: Lücken > 10 Tage zwischen Einheiten dieses Muskels → Frequenz/Anwesenheit ist der Engpass
    // • Schlaf: Ø < 6,5 h laut Check-ins → Erholung ist der Engpass
    const mSessions = recent.filter((s) => s.exercises.some((e) => !e.skipped && e.sets.some((x) => x.done) && exById.get(e.exerciseId)?.primary === m)).map((s) => s.date).sort();
    const longGap = mSessions.slice(1).some((d, i) => diffDays(d, mSessions[i]) > 10);
    const effort: number[] = [];
    for (const s of recent)
      for (const e of s.exercises)
        if (!e.skipped && exById.get(e.exerciseId)?.primary === m)
          for (const x of e.sets) {
            const r = x.done ? confirmedRir(x, e.targetRir) : null;
            if (r != null) effort.push(r - e.targetRir);
          }
    const farFromFailure = effort.length >= 4 && effort.reduce((a, b) => a + b, 0) / effort.length >= 1.5;
    const sleepVals = ciDays.map(([, c]) => c.sleepHours).filter((x) => x > 0);
    const lowSleep = sleepVals.length >= 3 && sleepVals.reduce((a, b) => a + b, 0) / sleepVals.length < 6.5;
    const sore = ciDays.map(([, c]) => c.soreness?.[m] ?? 0);
    const avgSore = sore.length ? sore.reduce((a, b) => a + b, 0) / sore.length : 0;
    let factor = prev.factor;
    let reason: string;
    if (wsum < 4 && avgSore < 2) {
      // Unsichere Datenlage: Trend anzeigen, aber nichts automatisch ändern
      reason = `Bester Satz ${trend >= 0 ? '+' : ''}${fmtNum(trend, 0)} % aus nur ${wsum} vergleichbaren Einheiten – noch unsicher, Volumen bleibt`;
    } else if (trend <= -2 || avgSore >= 2) {
      factor = clamp(+(prev.factor * 0.85).toFixed(2), 0.7, 1.3);
      reason = trend <= -2 ? `Kraft (bester Satz) ${fmtNum(trend, 0)} % in 4 Wochen → Volumen −15 % für bessere Erholung (Modellregel, Schwelle anpassbar)` : 'Häufig starker Muskelkater → Volumen −15 % (Modellregel)';
    } else if (trend < 1.5 && (farFromFailure || longGap || lowSleep)) {
      reason = `Stagnation (bester Satz ${trend >= 0 ? '+' : ''}${fmtNum(trend, 0)} % in 4 Wochen), aber wahrscheinlich nicht wegen zu wenig Volumen: ${[farFromFailure ? 'Sätze endeten meist deutlich vor dem Ziel-RIR' : '', longGap ? 'Lücken über 10 Tage zwischen den Einheiten' : '', lowSleep ? 'wenig Schlaf (Ø < 6,5 h)' : ''].filter(Boolean).join(', ')} → Volumen bleibt`;
    } else if (trend < 1.5 && avgSore < 1.5 && (avgReady == null || avgReady >= 55)) {
      factor = clamp(+(prev.factor + 0.1).toFixed(2), 0.7, 1.3);
      reason = `Stagnation (bester Satz ${trend >= 0 ? '+' : ''}${fmtNum(trend, 0)} % in 4 Wochen) bei guter Erholung → +10 % Volumen (Modellregel, Schwelle anpassbar)`;
    } else if (trend >= 1.5) {
      reason = `Fortschritt: bester Satz +${fmtNum(trend, 0)} % in 4 Wochen → Volumen bleibt`;
    } else {
      reason = 'Stagnation, aber Erholung eingeschränkt → Volumen bleibt, Fokus auf Schlaf/Regeneration';
    }
    if (factor !== prev.factor) changes.push(`${MUSCLE[m].label}: ${factor > prev.factor ? '+' : '−'}${Math.round(Math.abs(factor - prev.factor) * 100)} % Volumen`);
    map[m] = { factor, updatedOn: today, reason, trend: +trend.toFixed(1), ...(factor !== prev.factor ? { changedOn: today, change: +(factor - prev.factor).toFixed(2) } : prev.changedOn ? { changedOn: prev.changedOn, change: prev.change } : {}) };
  }
  return { map, changes };
}

/** Lernt das persönliche Trainingstempo aus einer abgeschlossenen Einheit (gleitender Mittelwert) */
export function calibrateTime(session: Session, prev: number, samples: number, endedAt = Date.now()): { factor: number; samples: number; ratio: number | null } {
  const doneSets = session.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
  const actual = (endedAt - session.startedAt) / 60000;
  if (!session.estMinutes || !session.plannedSets || doneSets < 6 || actual < 15 || actual > 200) return { factor: prev, samples, ratio: null };
  const expected = 7 + (session.estMinutes - 7) * (doneSets / session.plannedSets);
  const ratio = clamp(actual / expected, 0.6, 1.6);
  const alpha = samples < 3 ? 0.5 : 0.3;
  const factor = clamp(+(prev + alpha * (ratio - prev)).toFixed(3), 0.75, 1.4);
  return { factor, samples: samples + 1, ratio };
}
