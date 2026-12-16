import { occurrences } from './occurrences';
import { doneOnly, memo } from './memo';
import { readinessScore } from './readiness';
import type { CheckIn, Exercise, ProgressionAdvice, Session, SetLog, Settings } from '../lib/types';
import { e1rm, fmtNum, fmtShortDay, nextWeight, prevWeight, weightSteps } from '../lib/utils';
import { DEFAULT_EXERCISES } from '../data/exercises';
import { confirmedRir } from './style';
import { assumedRir, capacityFor, expectedSetReps, exposureCapacity, heaviestFor, ladder, predictReps, robustCapacity, setCapacity, setDrop } from './capacity';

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
  // je Datenstand und Übung nur einmal (unveränderliche Daten, siehe memo.ts); Kopie der Liste, da Aufrufer sie umdrehen
  // liest nur abgeschlossene Trainings → Schlüssel ist deren (beim Abhaken unveränderte) Liste
  const done = doneOnly(sessions);
  return memo('exposures', done, exerciseId, () => exposuresOf(exerciseId, done), 512).slice();
}
function exposuresOf(exerciseId: string, sessions: Session[]): Exposure[] {
  const out: Exposure[] = [];
  for (const [s, se] of occurrences(sessions, exerciseId)) {
    if (s.status !== 'done') continue;
    {
      if (se.skipped || se.excluded) continue;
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
  const [ex, , , , , targetRir] = args;
  const a = adviseExerciseCore(...args);
  const tr = targetRir ?? ex.targetRir;
  const top = a.repMax ?? ex.repMax;
  if (ex.equipment === 'bodyweight' && !(a.weight ?? 0)) a.increaseRule = `Schwerer machen (Variante oder Zusatzgewicht), sobald alle Sätze ${top} Wdh. bei höchstens ${tr + 1} RIR erreichen.`;
  else if (!a.increaseRule) a.increaseRule = `Erstes Training: Gewicht wählen, mit dem du ca. ${a.repTarget} Wdh. bei ${tr} RIR schaffst – ab dann rechnet die App mit deiner tatsächlichen Leistung.`;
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
  // Lernen aus deinem Feedback – verändert, WIE SICHER die nächste Stufe sitzen muss, nicht den Wiederholungsbereich:
  // „zu schwer“ → nächste Stufe erst, wenn dort ~1 Wdh. mehr Puffer bleibt; „zu leicht“ → 1 Wdh. weniger Puffer;
  // zweimal Steigerung abgelehnt → 1 Wdh. mehr Puffer.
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
  const learnTxt = learn.length ? ` (Angepasst, weil ${learn.join(' und ')}.)` : '';
  if (new Set(last.sets.map((s) => s.weight)).size > 1) res.lastDetail = last.sets.map((s) => `${fmtNum(s.weight ?? 0)} × ${s.reps}`).join(' · ');
  // Gemischte Gewichte: schwerere Sätze getrennt bewerten
  const heavier = last.sets.filter((s) => (s.weight ?? 0) > w);
  const heavyMax = heavier.length ? Math.max(...heavier.map((s) => s.weight ?? 0)) : 0;
  // Kontext für Unterschreitungen: Anstrengung, Pausen, Tagesform
  const lowEffort = avgRir != null && avgRir >= targetRir + 2;
  const times = last.sets.map((s) => s.doneAt).filter((x): x is number => x != null).sort((a, b) => a - b);
  const gaps = times.slice(1).map((x, i) => (x - times[i]) / 1000).filter((g) => g > 5 && g < 900);
  const medGap = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : null;
  const shortRest = medGap != null && medGap < ex.restSec * 0.6;
  const rd = readinessScore(ctx.checkIns[last.date]);
  const badDay = rd != null && rd < 45;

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

  // ── Leistungsmodell (siehe capacity.ts): was schaffst du aktuell, und wo landest du mit welchem Gewicht?
  // Basis ist der beste Satz der letzten Einheit (inkl. Reserve) – bei gemischten Gewichten zählt also auch ein schwererer
  // Satz –, gestützt durch die beiden vorherigen normalen Einheiten (ein einzelner schwächerer Tag senkt nichts).
  const capHist = [last, ...hist.slice(1).filter((h) => !weakDay(h))].map((h) => ({ date: h.date, sets: h.sets, targetRir: h.targetRir }));
  const cap = robustCapacity(capHist, { repMin, repMax });
  // „Zu leicht“ ohne bestätigten RIR: die Reserve war größer als angenommen → ~1 Wdh. mehr Leistung ansetzen
  const easyBonus = fb === 'easy' && avgRir == null ? w / 30 : 0;
  const C = cap.C + easyBonus;
  // Für STEIGERUNGEN zählt nur die letzte Einheit selbst – die Stütze aus früheren Einheiten schützt nur vor unnötigem Senken
  const Cup = cap.last + easyBonus;
  res.capacity = C;
  // Puffer: Mit der nächsten Stufe soll der 1. Satz voraussichtlich mind. 1 Wdh. über dem unteren Ende liegen, damit auch
  // die Folgesätze (normaler Abfall) im Bereich bleiben. Feedback verschiebt den Puffer (0–3).
  // Puffer 0 = klassische doppelte Progression: steigern, sobald die nächste Stufe im 1. Satz voraussichtlich das untere Ende
  // erreicht. Feedback/Ablehnungen machen die Steigerung vorsichtiger (+1 je Signal), „zu leicht“ nicht noch früher (min. 0).
  const buffer = Math.max(0, Math.min(2, adj));
  const predW = predictReps(C, w, targetRir);
  const predUp = predictReps(Cup, w, targetRir);
  const predNext = next > w ? predictReps(Cup, next, targetRir) : predUp;
  // Ab wie vielen Wdh. im 1. Satz bei w reicht es für die nächste Stufe (1. Satz dort ≥ unteres Ende + Puffer)?
  const need = (buf: number) => (next > w ? Math.ceil(predictReps(capacityFor(next, repMin + buf, targetRir), w, targetRir) - 1e-9) : repMax);
  const needBase = need(0);
  // Bereich nur erweitern, wenn die nächste Stufe so groß ist, dass selbst das obere Ende nicht reicht – und nur so weit wie nötig.
  // Feedback verschiebt den Zeitpunkt der Steigerung, aber nie über dieses obere Ende hinaus.
  const displayMax = next > w && needBase > repMax ? Math.min(30, needBase) : repMax;
  // Feedback/Ablehnung: Schwelle bis zu 2 Wdh. später – der angezeigte Bereich bleibt, der Text nennt den Grund
  const needAtW = Math.min(need(buffer), displayMax + 2);
  const minFirst = Math.max(repMin, Math.floor(predictReps(capacityFor(w, needAtW, targetRir), next, targetRir)));
  res.repMax = displayMax;
  if (displayMax > repMax)
    res.rangeNote = `Zielbereich ${repMin}–${displayMax} statt ${repMin}–${repMax}: Die nächste Stufe (${fmtNum(next)} kg) ist +${Math.round(jump * 100)} % schwerer. Damit du danach noch im Bereich landest, zuerst bis ~${displayMax} Wdh. aufbauen – nah am Versagen wirken auch höhere Wdh.-Zahlen ähnlich gut.`;
  const ladderW = ladder(w, ex, ctx.settings);
  // Schon einmal schwerer im Bereich trainiert (letzte 2 normalen Einheiten)? Dann darf die Empfehlung direkt dorthin.
  const doneHeavier = capHist
    .slice(0, 2)
    .flatMap((h) => h.sets.filter((x) => (x.weight ?? 0) > w && (x.reps ?? 0) >= repMin && assumedRir(x, h.targetRir) <= h.targetRir + 1))
    .map((x) => x.weight ?? 0);
  const provenHeavy = doneHeavier.length ? Math.max(...doneHeavier) : 0;
  const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(x)));
  const rirTxt = avgRir != null ? ` mit Ø ${fmtNum(avgRir)} RIR` : '';
  const carriedTxt = cap.carried ? ' (Basis auch die Einheit davor – ein einzelner schwächerer Tag zählt nicht als Rückschritt)' : '';
  // unterhalb des Bereichs = Schnitt unter dem unteren Ende oder mehr als die Hälfte der Sätze darunter
  function belowRange(rs: number[]) {
    if (!rs.length) return false;
    return rs.reduce((x, y) => x + y, 0) / rs.length < repMin || rs.filter((r) => r < repMin).length > rs.length / 2;
  }
  const lighterFor = (minReps: number) => heaviestFor(C, ladderW.filter((x) => x < w), minReps, targetRir) ?? prevWeight(w, ex, ctx.settings);

  if (fb === 'hard' && predW < repMin + 1 && w > 0) {
    // zu schwer bewertet UND selbst frisch kaum im Bereich
    const lower = lighterFor(repMin + 1);
    res.type = 'decrease';
    res.weight = lower;
    res.repTarget = clamp(predictReps(C, lower, targetRir), repMin, displayMax);
    res.text = `Letztes Mal zu schwer (${reps.join('/')} Wdh. bei ${fmtNum(w)} kg) → heute ${fmtNum(lower)} kg, Ziel ~${res.repTarget} Wdh. im 1. Satz.`;
  } else if (next <= w && w > 0 && reps[0] >= repMax) {
    res.type = 'extend';
    res.repTarget = Math.min(30, Math.max(...reps));
    const up = ex.upgradeTo ? DEFAULT_EXERCISES.find((x) => x.id === ex.upgradeTo) : undefined;
    res.text = ex.homeLoad === 'bottles'
      ? `Mit ${fmtNum(w)} kg pro Hand (Flasche) liegen die Sätze am oberen Ende (${reps.join('/')}) – schwerer geht mit den Flaschen nicht.${up ? ` Nächster Schritt: „${up.name}“ mit deiner Hantel – beim nächsten Heimtraining plant die App diese Variante ein (eigener Verlauf).` : ' Schwerer machen ohne Gewicht: 3 s ablassen, oben 1–2 s halten, 1½-Wiederholungen – bis ~30 Wdh. nah am Versagen bleibt der Reiz wirksam.'}`
      : `${fmtNum(w)} kg ist das schwerste verfügbare Gewicht und die Sätze liegen am oberen Ende (${reps.join('/')}). Schwerer machen ohne Gewicht: 3 s ablassen, 1–2 s Pause in der Dehnung, 1½-Wiederholungen oder eine schwerere Variante – bis ~30 Wdh. nah am Versagen bleibt der Reiz wirksam.`;
  } else if (next > w && predUp >= needAtW - 1e-9) {
    // Steigern: die nächste Stufe passt voraussichtlich in den Bereich. Normalerweise eine Stufe; mehr nur, wenn du das
    // schwerere Gewicht zuletzt schon im Bereich geschafft hast.
    const fits = heaviestFor(Cup, ladderW.filter((x) => x > w), minFirst, targetRir) ?? next;
    const to = Math.max(next, Math.min(fits, Math.max(next, provenHeavy)));
    res.type = 'increase';
    res.weight = to;
    res.repTarget = clamp(predictReps(Cup, to, targetRir), repMin, displayMax);
    res.text = `${to > next ? `Du hast ${fmtNum(provenHeavy)} kg zuletzt schon im Bereich geschafft` : `1. Satz ${reps[0]} Wdh. bei ${fmtNum(w)} kg${rirTxt}`} → ${fmtNum(to)} kg, voraussichtlich ~${res.repTarget} Wdh. im 1. Satz bei ${targetRir} RIR. Nicht alle Sätze müssen dafür am oberen Ende gewesen sein – ein normaler Abfall in den Folgesätzen ist eingeplant.${carriedTxt}${learnTxt}`;
  } else if (next > w && reps[0] >= repMax && displayMax > repMax) {
    // oberes Ende erreicht, aber die nächste Stufe ist (noch) zu groß → Wiederholungen weiter steigern
    res.type = 'extend';
    res.repTarget = clamp(Math.max(predW, reps[0]) + 1, repMin, displayMax);
    res.text = `Oberes Ende erreicht (${reps.join('/')}), aber ${fmtNum(next)} kg wären +${Math.round(jump * 100)} % – damit lägst du voraussichtlich nur bei ~${Math.max(0, Math.round(predNext))} Wdh. Erst bis ~${needAtW} Wdh. im 1. Satz steigern, dann Gewicht erhöhen.${learnTxt}`;
  } else if (predW < repMin - 1 && w > 0) {
    // auch bei voller Erholung voraussichtlich unter dem Bereich (robuste Leistung, nicht nur die letzte Einheit)
    const lower = lighterFor(repMin + 1);
    const prevBelow = hist[1] && !weakDay(hist[1]) && workingWeight(hist[1].sets) === w && predictReps(exposureCapacity(hist[1].sets, hist[1].targetRir, { repMin, repMax }), w, hist[1].targetRir) < repMin - 1;
    const ctxNotes: string[] = [];
    if (shortRest) ctxNotes.push(`Pausen waren kurz (Ø ${Math.round(medGap! / 60 * 10) / 10} min statt ${Math.round(ex.restSec / 6) / 10} min)`);
    if (badDay) ctxNotes.push('Tagesform war schwach (Check-in)');
    if (lowEffort) ctxNotes.push(`Sätze endeten weit vor dem Versagen (Ø ${fmtNum(avgRir!)} RIR)`);
    const heavyReps = heavier.filter((x) => x.weight === heavyMax).map((x) => x.reps ?? 0);
    const heavyNote = heavier.length ? (heavyReps.some((x) => x < repMin) ? ` ${fmtNum(heavyMax)} kg war mit ${heavyReps.join('/')} Wdh. für ${repMin}–${repMax} zu schwer.` : ` (${fmtNum(heavyMax)} kg-Sätze sind eingerechnet.)`) : '';
    if (prevBelow && lower < w) {
      res.type = 'decrease';
      res.weight = lower;
      res.repTarget = clamp(predictReps(C, lower, targetRir), repMin, displayMax);
      res.text = `Deutliche Empfehlung: ${fmtNum(lower)} kg. Zweimal in Folge reichte die Leistung bei ${fmtNum(w)} kg nicht für ${repMin}+ Wdh. – mit ${fmtNum(lower)} kg voraussichtlich ~${res.repTarget} Wdh.${heavyNote} Anderes Gerät oder Eingabefehler? Dann ablehnen und Grund angeben.`;
    } else if (!lowEffort && !badDay && lower < w) {
      res.type = 'decrease';
      res.cautious = true;
      res.weight = lower;
      res.repTarget = clamp(predictReps(C, lower, targetRir), repMin, displayMax);
      res.text = `Vorsichtige Empfehlung: ${fmtNum(lower)} kg. Bei ${fmtNum(w)} kg zuletzt ${reps.join('/')} Wdh. – voraussichtlich auch frisch unter ${repMin}.${heavyNote}${ctxNotes.length ? ` Mögliche Ursache: ${ctxNotes.join(', ')}.` : ''} War es nur ein schwacher Tag, kannst du auch bei ${fmtNum(w)} kg bleiben.`;
    } else {
      res.type = 'hold';
      res.repTarget = repMin;
      res.text = `Gewicht halten (${fmtNum(w)} kg), Ziel mindestens ${repMin} Wdh. im 1. Satz (zuletzt ${reps.join('/')}).${ctxNotes.length ? ` Hinweis: ${ctxNotes.join(', ')} – darum noch keine Gewichtsreduktion.` : ''}`;
    }
  } else {
    // Doppelte Progression: Gewicht halten, Wdh. steigern (Wdh.-Progression ist ein vollwertiger Reiz, Plotkin 2022)
    res.type = 'hold';
    res.repTarget = clamp(predW + 1, repMin, displayMax);
    const belowNote = belowRange(reps) ? ` Sätze unter ${repMin} nach schwereren oder vorherigen Sätzen sind normale Ermüdung – entscheidend ist, dass du frisch im Bereich liegst.` : '';
    res.text = `Doppelte Progression: ${fmtNum(w)} kg halten und Wdh. steigern (letztes Mal ${res.lastDetail ?? reps.join('/')}). Ziel heute ~${res.repTarget} im 1. Satz${next > w ? `; ab ~${needAtW} Wdh. im 1. Satz geht es auf ${fmtNum(next)} kg` : ''}.${belowNote}${carriedTxt}${learnTxt}`;
  }
  // Bereich und Regel beziehen sich auf das EMPFOHLENE Gewicht (nach Steigerung/Senkung die neue Stufe)
  const bw = res.weight != null && res.weight > 0 ? res.weight : w;
  const nb = nextWeight(bw, ex, ctx.settings);
  const needB = (buf: number) => (nb > bw ? Math.ceil(predictReps(capacityFor(nb, repMin + buf, targetRir), bw, targetRir) - 1e-9) : repMax);
  const maxB = nb > bw && needB(0) > repMax ? Math.min(30, needB(0)) : repMax;
  const ruleNeed = Math.min(needB(buffer), maxB + 2);
  const ruleMin = Math.max(repMin, Math.floor(predictReps(capacityFor(bw, ruleNeed, targetRir), nb, targetRir)));
  if (bw !== w) {
    res.repMax = maxB;
    res.rangeNote = maxB > repMax ? `Zielbereich ${repMin}–${maxB} statt ${repMin}–${repMax}: Die nächste Stufe (${fmtNum(nb)} kg) ist +${Math.round(((nb - bw) / bw) * 100)} % schwerer. Damit du danach noch im Bereich landest, zuerst bis ~${maxB} Wdh. aufbauen – nah am Versagen wirken auch höhere Wdh.-Zahlen ähnlich gut.` : undefined;
    if (res.repTarget > maxB) res.repTarget = maxB;
  }
  res.increaseRule =
    nb > bw
      ? `Auf ${fmtNum(nb)} kg erhöhen, sobald der 1. Satz bei ${fmtNum(bw)} kg ~${ruleNeed} Wdh. mit ${targetRir} RIR schafft – dann landest du mit ${fmtNum(nb)} kg voraussichtlich bei ${ruleMin}+ Wdh. Die Folgesätze müssen nicht am oberen Ende sein.${res.repMax! > repMax ? ` (Sprung +${Math.round(((nb - bw) / bw) * 100)} % – deshalb Bereich bis ${res.repMax}.)` : ''}`
      : `Schwerstes verfügbares Gewicht – weiter über Wdh., Tempo oder eine schwerere Variante steigern.`;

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

/**
 * Wiederholungsziel für Satz k – passt sich an das an, was heute tatsächlich geschafft wurde (Modellregel):
 * 1. Gibt es heute schon einen erledigten Satz davor: aus dessen Leistung (inkl. Reserve) für das Gewicht dieses Satzes,
 *    minus normalem Abfall (~8 %, mind. 1 Wdh.). Ein starker 1. Satz hebt die Ziele, ein schwacher senkt sie.
 * 2. Sonst gleiches Gewicht wie letztes Mal im selben Satz: so viele Wdh. wie damals, +1 – angepasst an die damalige
 *    Reserve (damals bis zum Versagen bei heute Ziel 1 RIR → gleiche Wdh. statt +1), damit Ziel und Ziel-RIR zusammenpassen.
 * 3. Sonst aus der geschätzten Leistung (Empfehlung) für dieses Gewicht, minus Abfall je Folgesatz.
 */
export function repGoal(o: {
  k: number;
  w: number | null;
  repMin: number;
  repMax: number;
  targetRir: number;
  /** heutige Sätze dieser Übung (in Reihenfolge) */
  today: SetLog[];
  /** derselbe Satz letztes Mal */
  last?: { w: number; r: number; rir?: number | null } | null;
  capacity?: number;
  repTarget?: number;
}): number {
  const { k, w, repMin, repMax, targetRir: tr } = o;
  const prev = [...o.today.slice(0, k)].reverse().find((x) => x.done && (x.reps ?? 0) > 0 && (x.weight ?? 0) > 0);
  if (prev && w && w > 0) {
    const pred = predictReps(setCapacity(prev, tr), w, tr);
    const g = Math.round(pred - setDrop(pred));
    return Math.max(1, Math.min(g, Math.max(repMax, prev.reps ?? 0)));
  }
  if (o.last && w != null && o.last.w === w) {
    const reserve = o.last.rir ?? tr;
    const g = o.last.r + Math.max(0, Math.min(3, reserve - tr + 1));
    return Math.max(1, Math.min(g, Math.max(repMax, o.last.r)));
  }
  if (o.capacity && w && w > 0) {
    // +1 Wdh. als Progression nur bei gleichem oder leichterem Gewicht – nach einer Steigerung IST das Gewicht die Progression
    const first = predictReps(o.capacity, w, tr) + (o.last && w > o.last.w ? 0 : 1);
    return Math.max(1, Math.min(repMax, Math.round(expectedSetReps(first, k))));
  }
  return Math.max(repMin, (o.repTarget ?? Math.round((repMin + repMax) / 2)) - k);
}
