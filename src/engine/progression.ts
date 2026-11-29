import { readinessScore } from './readiness';
import type { CheckIn, Exercise, ProgressionAdvice, Session, SetLog, Settings } from '../lib/types';
import { e1rm, fmtNum, fmtShortDay, nextWeight, prevWeight, weightSteps } from '../lib/utils';
import { DEFAULT_EXERCISES } from '../data/exercises';
import { confirmedRir } from './style';

export interface Exposure {
  date: string;
  t: number;
  sets: SetLog[];
  repMin: number;
  repMax: number;
  targetRir: number;
  feedback?: 'easy' | 'ok' | 'hard';
  decision?: 'accepted' | 'declined';
  warmup?: 'easy' | 'ok' | 'hard';
  declineReason?: string;
  sessionId: string;
  uid: string;
}

/** Vergangene Durchgänge einer Übung, neueste zuerst */
export function exposures(exerciseId: string, sessions: Session[]): Exposure[] {
  const out: Exposure[] = [];
  for (const s of sessions) {
    if (s.status !== 'done') continue;
    for (const se of s.exercises) {
      if (se.exerciseId !== exerciseId || se.skipped || se.excluded) continue;
      // Sätze ohne Gewicht zählen nur bei Körpergewicht (Gewicht = 0); sonst kann ohne Gewicht gar nicht gespeichert werden
      const sets = se.sets.filter((x) => x.done && x.reps != null && x.reps > 0).map((x) => (x.weight == null ? { ...x, weight: 0 } : x));
      if (!sets.length) continue;
      out.push({ date: s.date, t: s.endedAt ?? s.startedAt, sets, repMin: se.repMin, repMax: se.repMax, targetRir: se.targetRir, feedback: se.feedback, decision: se.decision, warmup: se.warmup, declineReason: se.declineReason, sessionId: s.id, uid: se.uid });
    }
  }
  return out.sort((a, b) => b.t - a.t);
}

/**
 * Beste e1RM-Schätzung einer Einheit. RIR fließt nur ein, wenn er bestätigt wurde (aktiv gewählt, MV, Versagen) –
 * ein vorausgefüllter, unveränderter Wert ist unbekannt und würde die Leistung künstlich erhöhen.
 */
export function bestE1rm(sets: SetLog[], targetRir?: number): number {
  return sets.reduce((b, s) => Math.max(b, e1rm(s.weight ?? 0, s.reps ?? 0, targetRir == null ? s.rir : confirmedRir(s, targetRir))), 0);
}

/** Arbeitsgewicht = häufigstes (bei Gleichstand höchstes) Gewicht der erledigten Sätze */
export function workingWeight(sets: SetLog[]): number {
  const counts = new Map<number, number>();
  for (const s of sets) counts.set(s.weight ?? 0, (counts.get(s.weight ?? 0) ?? 0) + 1);
  let best = 0,
    bestN = -1;
  for (const [w, n] of counts) if (n > bestN || (n === bestN && w > best)) (best = w), (bestN = n);
  return best;
}

interface AdviceCtx {
  settings: Settings;
  checkIns: Record<string, CheckIn>;
  /** aktuelles 7-Tage-Volumen / Ziel des Primärmuskels */
  volumeRatio?: number;
  today?: string;
}

/**
 * Übung mit fester Last (z. B. 2 Flaschen) ausgereizt: letzte Einheit mit dem schwersten möglichen Gewicht,
 * alle Sätze am oberen Ende des Bereichs. Dann soll der Plan die schwerere Variante (upgradeTo) nehmen.
 */
export function maxedOut(ex: Exercise, sessions: Session[], settings: Settings): boolean {
  const last = exposures(ex.id, sessions)[0];
  if (!last) return false;
  const list = weightSteps(ex, settings).list;
  const top = list?.length ? Math.max(...list) : Infinity;
  const done = last.sets.filter((x) => x.reps);
  return done.length > 0 && done.every((x) => (x.weight ?? 0) >= top - 1e-6 && (x.reps ?? 0) >= ex.repMax);
}

export function adviseExercise(...args: Parameters<typeof adviseExerciseCore>): ProgressionAdvice {
  const [ex, , ctx, , , targetRir] = args;
  const a = adviseExerciseCore(...args);
  const tr = targetRir ?? ex.targetRir;
  const top = a.repMax ?? ex.repMax;
  if (ex.equipment === 'bodyweight' && !(a.weight ?? 0)) a.increaseRule = `Schwerer machen (Variante oder Zusatzgewicht), sobald alle Sätze ${top} Wdh. bei höchstens ${tr + 1} RIR erreichen.`;
  else {
    const base = a.type === 'increase' || a.type === 'decrease' || a.type === 'deload' ? a.weight : a.lastWeight ?? a.weight;
    const nxt = base ? nextWeight(base, ex, ctx.settings) : null;
    a.increaseRule = nxt && base && nxt > base ? `Auf ${fmtNum(nxt)} kg erhöhen, sobald alle Sätze ${top} Wdh. bei höchstens ${tr + 1} RIR erreichen – oder der 1. Satz ${top + 2}+ und der Schnitt ${top - 1}+ Wdh.${(nxt - base) / base > 0.12 ? ` (Sprung +${Math.round(((nxt - base) / base) * 100)} % – deshalb Bereich bis ${top}).` : ''}` : `Erhöhen, sobald alle Sätze ${top} Wdh. bei höchstens ${tr + 1} RIR erreichen – oder der 1. Satz ${top + 2}+ und der Schnitt ${top - 1}+ Wdh.`;
  }
  return a;
}

function adviseExerciseCore(
  ex: Exercise,
  sessions: Session[],
  ctx: AdviceCtx,
  _repMin = ex.repMin,
  _repMax = ex.repMax,
  targetRir = ex.targetRir,
): ProgressionAdvice {
  // Grundlage ist immer der Wiederholungsbereich der Übung – ein in der Einheit bereits erweiterter Bereich
  // darf die Schwelle nicht erneut verschieben (sonst 8–12 → 14 → 16 …).
  const repMin = ex.repMin;
  const repMax = ex.repMax;
  void _repMin;
  void _repMax;
  const hist = exposures(ex.id, sessions);
  const base: ProgressionAdvice = {
    type: 'new',
    weight: null,
    repTarget: Math.round((repMin + repMax) / 2),
    text:
      ex.equipment === 'bodyweight'
        ? `Erstes Mal: so viele saubere Wdh. wie möglich, ca. ${targetRir} Wdh. vor dem Versagen aufhören (Bereich ${repMin}–${repMax}). Zu leicht? Schwerere Variante oder Flasche/Hantel als Zusatzgewicht.`
        : `Erstes Training: wähle ein Gewicht, mit dem du ca. ${Math.round((repMin + repMax) / 2)} Wdh. bei ${targetRir} RIR schaffst. Die App lernt ab dann mit.`,
    causes: [],
    setDelta: 0,
    rirDelta: 0,
    lastWeight: null,
    lastReps: [],
    lastDate: null,
    stalled: false,
    repMax,
  };
  if (!hist.length) return base;

  const last = hist[0];
  const w = workingWeight(last.sets);
  const atW = last.sets.filter((s) => s.weight === w);
  const reps = atW.map((s) => s.reps ?? 0);
  // nur bestätigte RIR-Angaben – vorausgefüllte Werte sind „unbekannt“ (nicht Versagen, nicht Reserve)
  const rirs = atW.map((s) => confirmedRir(s, last.targetRir)).filter((r): r is number => r != null);
  const avgRir = rirs.length ? rirs.reduce((a, b) => a + b, 0) / rirs.length : null;
  const res: ProgressionAdvice = { ...base, from: { sessionId: last.sessionId, uid: last.uid }, lastWeight: w, lastReps: last.sets.map((s) => s.reps ?? 0), lastDate: last.date, weight: w };

  // Körpergewicht ohne Zusatzlast: über Wiederholungen steigern, dann schwerere Variante/Zusatzgewicht
  if (ex.equipment === 'bodyweight' && w <= 0) {
    res.weight = null;
    res.lastWeight = null;
    const target = Math.min(repMax, Math.min(...reps) + 1);
    if (reps.every((r) => r >= repMax)) {
      res.type = 'extend';
      res.repTarget = repMax;
      res.text = `Alle Sätze am oberen Ende (${reps.join('/')} Wdh.). Nächster Schritt: schwerere Variante (z. B. Füße erhöht, langsamer ablassen) oder Zusatzgewicht (Flasche bzw. Hantel) und als Gewicht eintragen.`;
    } else {
      res.type = 'hold';
      res.repTarget = target;
      res.text = `Körpergewicht: Wiederholungen steigern (letztes Mal ${reps.join('/')}). Ziel ${target}+ pro Satz, ca. ${targetRir} Wdh. vor dem Versagen aufhören – bis ${repMax} Wdh. wirkt das genauso aufs Muskelwachstum wie schweres Training.`;
    }
    return res;
  }
  const next = nextWeight(w, ex, ctx.settings);
  const jump = w > 0 ? (next - w) / w : 0;
  const bigJump = jump > 0.12;
  // Lernen aus deinem Feedback:
  // „zu schwer“ → erst Wiederholungen festigen (+1 Wdh. über dem oberen Ende), „zu leicht“ → 1 Wdh. früher steigern,
  // zweimal Steigerung abgelehnt → die App wartet eine Wiederholung länger.
  const fb = last.feedback;
  const declined = hist.slice(0, 3).filter((h) => h.decision === 'declined').length;
  let adj = 0;
  const learn: string[] = [];
  if (fb === 'hard') {
    adj += 1;
    learn.push('du es zuletzt als zu schwer bewertet hast');
  }
  if (fb === 'easy') {
    adj -= 1;
    learn.push('du es zuletzt als zu leicht bewertet hast');
  }
  if (declined >= 2) {
    adj += 1;
    learn.push(`du die Steigerung ${declined}× abgelehnt hast`);
  }
  const topReps = (bigJump ? repMax + 2 : repMax) + adj;
  // Modellregel: Bei RIR ~1 in jedem Satz fallen die Wdh. von Satz zu Satz – „alle Sätze am oberen Ende“ wird dann kaum erreicht,
  // obwohl das Gewicht zu leicht ist. Daher auch steigern, wenn der 1. Satz ≥ oberes Ende + 2 und der Schnitt ≥ oberes Ende − 1 ist.
  const avgReps = reps.length ? reps.reduce((x, y) => x + y, 0) / reps.length : 0;
  const repDropReady = reps.length >= 2 && reps[0] >= topReps + 2 && avgReps >= topReps - 1;
  const rirOk = avgRir == null || avgRir <= targetRir + 1 || fb === 'easy';
  const tooEasy = fb !== 'hard' && ((avgRir != null && avgRir >= targetRir + 3) || (fb === 'easy' && reps.every((r) => r >= repMin)));
  const learnTxt = learn.length ? ` (Angepasst, weil ${learn.join(' und ')}.)` : '';
  if (new Set(last.sets.map((s) => s.weight)).size > 1) res.lastDetail = last.sets.map((s) => `${fmtNum(s.weight ?? 0)} × ${s.reps}`).join(' · ');
  // Der angezeigte Zielbereich muss zur Steigerungsregel passen
  res.repMax = Math.max(repMax, topReps);
  if (topReps > repMax) {
    const why: string[] = [];
    if (bigJump) why.push(`die nächste Gewichtsstufe (${fmtNum(next)} kg) wäre +${Math.round(jump * 100)} % – erst mehr Wdh. aufbauen`);
    if (learn.length) why.push(learn.join(' und '));
    res.rangeNote = `Zielbereich ${repMin}–${res.repMax} statt ${repMin}–${repMax}: ${why.join('; ')}.`;
  }
  // Gemischte Gewichte: schwerere Sätze getrennt bewerten
  const heavier = last.sets.filter((s) => (s.weight ?? 0) > w);
  const heavyMax = heavier.length ? Math.max(...heavier.map((s) => s.weight ?? 0)) : 0;
  const heavyReps = heavier.filter((s) => s.weight === heavyMax).map((s) => s.reps ?? 0);
  const heavyNote = heavier.length && heavyReps.some((r) => r < repMin) ? ` ${fmtNum(heavyMax)} kg war mit ${heavyReps.join('/')} Wdh. für ${repMin}–${res.repMax} zu schwer.` : '';
  // Kontext für Unterschreitungen: Anstrengung, Pausen, Tagesform
  const lowEffort = avgRir != null && avgRir >= targetRir + 2;
  const times = last.sets.map((s) => s.doneAt).filter((x): x is number => x != null).sort((a, b) => a - b);
  const gaps = times.slice(1).map((x, i) => (x - times[i]) / 1000).filter((g) => g > 5 && g < 900);
  const medGap = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : null;
  const shortRest = medGap != null && medGap < ex.restSec * 0.6;
  const rd = readinessScore(ctx.checkIns[last.date]);
  const badDay = rd != null && rd < 45;
  const lighterOk = last.sets.filter((s) => (s.weight ?? 0) < w && (s.reps ?? 0) >= repMin).map((s) => s.weight ?? 0);
  const lighter = lighterOk.length ? Math.max(...lighterOk) : null;

  // Vorübergehende Reduktion / schwacher Tag (schweres Aufwärmen, Live-Anpassung nach unten, Tagesform, schwacher Check-in)
  // ist keine neue Basis – sonst entsteht eine „Sperrklinke“ nach unten. Empfehlung dann aus der letzten normalen Einheit.
  const lastReady = readinessScore(ctx.checkIns[last.date]);
  const weakDay = (e: Exposure) => e.warmup === 'hard' || e.declineReason === 'dayform' || (readinessScore(ctx.checkIns[e.date]) ?? 100) < 45;
  if (fb !== 'hard' && hist.length >= 2 && weakDay(last)) {
    const alt = adviseExerciseCore(ex, sessions.filter((s) => s.id !== last.sessionId), ctx, _repMin, _repMax, targetRir);
    const why = last.warmup === 'hard' ? 'Aufwärmen fühlte sich schwer an' : lastReady != null && lastReady < 45 ? 'schwache Tagesform laut Check-in' : 'Tagesform';
    alt.text = `Die letzte Einheit (${fmtShortDay(last.date)}) war ein schwächerer Tag (${why}) und zählt nicht als neue Basis. ${alt.text}`;
    alt.lastDetail = res.lastDetail;
    return alt;
  }
  // „Unter dem Ziel“ = Schnitt unter dem unteren Ende oder mehr als die Hälfte der Sätze darunter –
  // ein einzelner letzter Satz darunter ist normaler Wiederholungsabfall (Modellregel)
  function belowRange(rs: number[]) {
    if (!rs.length) return false;
    return rs.reduce((x, y) => x + y, 0) / rs.length < repMin || rs.filter((r) => r < repMin).length > rs.length / 2;
  }
  if (fb === 'hard' && belowRange(reps) && w > 0) {
    const lower = prevWeight(w, ex, ctx.settings);
    res.type = 'decrease';
    res.weight = lower;
    res.repTarget = repMin + 2;
    res.text = `Letztes Mal zu schwer und unter ${repMin} Wdh. → heute ${fmtNum(lower)} kg und sauber im Bereich aufbauen.`;
  } else if (atW.length >= 1 && (reps.every((r) => r >= topReps) || repDropReady) && rirOk && next > w) {
    res.type = 'increase';
    res.weight = next;
    res.repTarget = repMin + (bigJump ? 0 : 1);
    res.text = `${reps.every((r) => r >= topReps) ? 'Alle Sätze' : `1. Satz ${reps[0]} Wdh., Schnitt ${fmtNum(avgReps, 1)} –`} bei ${fmtNum(w)} kg am oberen Ende (${reps.join('/')} Wdh.)${avgRir != null ? ` mit Ø ${fmtNum(avgRir)} RIR` : ''} → nächste Stufe ${fmtNum(next)} kg, Ziel ${res.repTarget}+ Wdh.${learnTxt}`;
  } else if (atW.length >= 1 && reps.every((r) => r >= topReps) && next <= w && w > 0) {
    res.type = 'extend';
    res.repTarget = Math.min(30, Math.max(...reps));
    const up = ex.upgradeTo ? DEFAULT_EXERCISES.find((x) => x.id === ex.upgradeTo) : undefined;
    res.text = ex.homeLoad === 'bottles'
      ? `Mit ${fmtNum(w)} kg pro Hand (Flasche) liegen alle Sätze am oberen Ende (${reps.join('/')}) – schwerer geht mit den Flaschen nicht.${up ? ` Nächster Schritt: „${up.name}“ mit deiner Hantel – beim nächsten Heimtraining plant die App diese Variante ein (eigener Verlauf).` : ' Schwerer machen ohne Gewicht: 3 s ablassen, oben 1–2 s halten, 1½-Wiederholungen – bis ~30 Wdh. nah am Versagen bleibt der Reiz wirksam.'}`
      : `${fmtNum(w)} kg ist das schwerste verfügbare Gewicht und alle Sätze liegen am oberen Ende (${reps.join('/')}). Schwerer machen ohne Gewicht: 3 s ablassen, 1–2 s Pause in der Dehnung, 1½-Wiederholungen oder eine schwerere Variante – bis ~30 Wdh. nah am Versagen bleibt der Reiz wirksam.`;
  } else if (reps.every((r) => r >= repMax) && rirOk && bigJump) {
    res.type = 'extend';
    res.repTarget = Math.min(topReps, Math.max(...reps) + 1);
    res.text = `Oberes Ende erreicht, aber die nächste Stufe (${fmtNum(next)} kg) wäre +${Math.round(jump * 100)} %. Erst auf ${topReps} Wdh. steigern (Wiederholungs-Erweiterung), dann Gewicht erhöhen.`;
  } else if (tooEasy && next > w) {
    res.type = 'increase';
    res.weight = next;
    res.repTarget = repMin + 1;
    res.text = fb === 'easy' ? `Du hast ${fmtNum(w)} kg zuletzt als zu leicht bewertet → heute ${fmtNum(next)} kg.` : `Letztes Mal Ø ${fmtNum(avgRir!)} RIR – deutlich leichter als Ziel-RIR ${targetRir}. Gewicht auf ${fmtNum(next)} kg erhöhen.`;
  } else if (belowRange(reps)) {
    const prevBelow = hist[1] && workingWeight(hist[1].sets) === w && belowRange(hist[1].sets.filter((s) => s.weight === w).map((s) => s.reps ?? 0));
    const avg = reps.reduce((x, y) => x + y, 0) / reps.length;
    const deficit = repMin - avg;
    const lower = lighter ?? prevWeight(w, ex, ctx.settings);
    const ctxNotes: string[] = [];
    if (shortRest) ctxNotes.push(`Pausen waren kurz (Ø ${Math.round(medGap! / 60 * 10) / 10} min statt ${Math.round(ex.restSec / 6) / 10} min)`);
    if (badDay) ctxNotes.push('Tagesform war schwach (Check-in)');
    if (lowEffort) ctxNotes.push(`Sätze endeten weit vor dem Versagen (Ø ${fmtNum(avgRir!)} RIR)`);
    if (prevBelow && lower < w) {
      // wiederholte Unterschreitung → klare Anpassung
      res.type = 'decrease';
      res.weight = lower;
      res.repTarget = repMin + 1;
      res.text = `Deutliche Empfehlung: ${fmtNum(lower)} kg. Zweimal in Folge unter ${repMin} Wdh. bei ${fmtNum(w)} kg – mit weniger Gewicht wieder sauber im Bereich ${repMin}–${res.repMax} aufbauen.${heavyNote} Anderes Gerät oder Eingabefehler? Dann ablehnen und Grund angeben.`;
    } else if (deficit >= 3 && !lowEffort && !badDay && lower < w) {
      // einzelne deutlich schwache Einheit → vorsichtige Empfehlung, ablehnbar
      res.type = 'decrease';
      res.cautious = true;
      res.weight = lower;
      res.repTarget = repMin;
      res.text = `Vorsichtige Empfehlung: ${fmtNum(lower)} kg. Bei ${fmtNum(w)} kg zuletzt ${reps.join('/')} Wdh. – deutlich unter ${repMin}.${heavyNote}${ctxNotes.length ? ` Mögliche Ursache: ${ctxNotes.join(', ')}.` : ''} War es nur ein schwacher Tag, kannst du auch bei ${fmtNum(w)} kg bleiben.`;
    } else {
      res.type = 'hold';
      res.repTarget = repMin;
      res.text = `Gewicht halten (${fmtNum(w)} kg), Ziel mindestens ${repMin} Wdh. pro Satz (zuletzt ${reps.join('/')}).${heavyNote}${ctxNotes.length ? ` Hinweis: ${ctxNotes.join(', ')} – darum noch keine Gewichtsreduktion.` : ''}`;
    }
  } else {
    res.type = 'hold';
    const target = Math.min(repMax, Math.min(...reps) + 1);
    res.repTarget = target;
    res.text = `Doppelte Progression: ${fmtNum(w)} kg halten und Wdh. steigern (letztes Mal ${reps.join('/')}). Ziel: ${target}+ pro Satz, bis alle Sätze ${topReps} erreichen.${learnTxt}`;
  }

  // Stagnations- und Leistungsabfall-Erkennung über e1RM
  // Stagnation nie aus einem einzelnen schwachen Tag ableiten: solche Einheiten zählen nicht
  const series = hist.filter((h) => !(h.warmup === 'hard' || h.declineReason === 'dayform' || (readinessScore(ctx.checkIns[h.date]) ?? 100) < 45)).slice(0, 4).map((h) => bestE1rm(h.sets, h.targetRir));
  // Am schwersten verfügbaren Gewicht mit allen Sätzen am oberen Ende begrenzt das Equipment, nicht die Erholung → keine „Stagnation“
  const equipmentCap = res.type === 'extend' && nextWeight(w, ex, ctx.settings) <= w;
  if (series.length >= 3 && !equipmentCap) {
    const [a, b, c] = series;
    // nach bewusster Gewichtsreduktion keine „Stagnation“ melden (e1RM sinkt dann zwangsläufig)
    const olderWs = Math.max(...hist.slice(1, 4).map((h) => workingWeight(h.sets)));
    const stalled = a <= c * 1.01 && b <= c * 1.01 && w >= olderWs;
    const prevBest = Math.max(...series.slice(1));
    const older = Math.max(...series.slice(2));
    // Leistungsabfall nur werten, wenn das Arbeitsgewicht nicht bewusst reduziert wurde
    const olderW = Math.max(...hist.slice(2, 4).map((h) => workingWeight(h.sets)));
    const declining = a < older * 0.95 && b < older * 0.98 && w >= olderW;
    if (stalled || declining) {
      res.stalled = true;
      const causes: string[] = [];
      const sleepVals = Object.entries(ctx.checkIns)
        .sort(([x], [y]) => (x < y ? 1 : -1))
        .slice(0, 7)
        .map(([, c]) => c.sleepHours);
      const avgSleep = sleepVals.length ? sleepVals.reduce((x, y) => x + y, 0) / sleepVals.length : null;
      if (avgSleep != null && avgSleep < 6.5) causes.push(`wenig Schlaf (Ø ${fmtNum(avgSleep)} h)`);
      if (ctx.volumeRatio != null && ctx.volumeRatio > 1.25) causes.push('hohes Wochenvolumen für diesen Muskel');
      const gaps = hist.slice(0, 3).map((h, i, arr) => (i < arr.length - 1 ? (h.t - arr[i + 1].t) / 86_400_000 : 0));
      if (gaps.some((g) => g > 10)) causes.push('lange Pausen zwischen den Einheiten');
      if (avgRir != null && avgRir > targetRir + 1.5) causes.push('Sätze weit vom Muskelversagen entfernt');
      if (!causes.length) causes.push('mögliche akkumulierte Ermüdung');
      res.causes = causes;
      if (declining) {
        res.type = 'deload';
        res.weight = prevWeight(w, ex, ctx.settings);
        res.setDelta = -1;
        res.rirDelta = 1;
        res.repTarget = repMin + 1;
        res.text = `Leistung gesunken (e1RM −${Math.round((1 - a / prevBest) * 100)} %). Leichte Entlastung: ${fmtNum(res.weight)} kg, 1 Satz weniger, +1 RIR. Mögliche Ursachen: ${causes.join(', ')}.`;
      } else {
        if (ctx.volumeRatio != null && ctx.volumeRatio > 1.25) res.setDelta = -1;
        res.text += ` Stagnation über 3 Einheiten erkannt – mögliche Ursachen: ${causes.join(', ')}.${res.setDelta < 0 ? ' Volumen wird um 1 Satz reduziert.' : ' Bleibt sie bestehen, Übungsvariante tauschen.'}`;
      }
    }
  }
  return res;
}
