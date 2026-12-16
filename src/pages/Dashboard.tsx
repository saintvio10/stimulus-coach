import { useEffect, useState } from 'react';
import { useNow, usePlan } from '../lib/hooks';
import { DayPicker, HomeHeader, SwipeDays } from '../components/Home';
import { dateKey } from '../lib/utils';
import { useStore } from '../lib/store';
import type { AppData } from '../lib/types';
import { weekSnapshot } from '../engine/targets';
import { prunePlanLog, slimPlan } from '../engine/planHistory';
import { BackupReminder } from '../components/Backup';
import { RecentWorkouts } from '../components/RecentWorkouts';
import { WrappedCard } from '../components/Wrapped';
import { ConfirmPlanned } from '../components/Plans';
import { StaleSessionCard } from '../components/Recovery';
import { MoreOverview, WeekCard } from '../components/HomeSections';

/**
 * Übersicht in drei Zonen:
 * 1. Heute – Tagesplan mit Start (das, was man täglich braucht)
 * 2. Diese Woche – Wochenziel, Serie, Aufgaben, Termine in einer Karte mit Reitern
 * 3. Mehr (eingeklappt) – je eine Zeile zu Erholung, Aufbau, Kennzahlen, Rekorde mit Link zur Detailansicht
 * Hinweise (Termin bestätigen, Backup, Jahresrückblick) erscheinen oben nur, wenn es etwas zu tun gibt.
 */
export default function Dashboard() {
  const plan = usePlan();
  const todayKey = dateKey(useNow());
  const [day, setDay] = useState(todayKey);
  useEffect(() => setDay(todayKey), [todayKey]);
  // Wochenziele der laufenden Kalenderwoche festhalten – der Rückblick bewertet abgeschlossene Wochen damit stabil
  const volumeAdjust = useStore((x) => x.volumeAdjust);
  const profile = useStore((x) => x.profile);
  useEffect(() => {
    const st = useStore.getState();
    if (st.demoMode) return;
    const w = weekSnapshot(st as unknown as AppData, plan.spw, todayKey);
    // gleicher Schnappschuss schon gespeichert: nicht erneut schreiben
    if (w && JSON.stringify(st.weekTargets?.[w.start]) !== JSON.stringify(w.snap))
      st.mutate((d) => {
        d.weekTargets = { ...(d.weekTargets ?? {}), [w.start]: w.snap };
      });
  }, [plan.spw, todayKey, volumeAdjust, profile]);
  // heutigen Tagesplan festhalten (solange heute noch kein Training gestartet wurde) – für Rückblick und Nachtragen
  useEffect(() => {
    const st = useStore.getState();
    if (st.demoMode || st.sessions.some((x) => x.date === todayKey)) return;
    const p = plan.sessions.find((x) => x.date === todayKey && !x.rest && x.exercises.length);
    if (!p) return;
    const slim = slimPlan(p);
    const prev = st.planLog?.[todayKey];
    const sig = (e: typeof slim) => JSON.stringify(e.exercises.map((x) => [x.exerciseId, x.sets, x.recWeight, x.repTarget]));
    if (prev && sig(prev) === sig(slim) && prev.label === slim.label) return;
    st.mutate((d) => {
      d.planLog = prunePlanLog({ ...(d.planLog ?? {}), [todayKey]: slim }, todayKey);
    });
  }, [plan, todayKey]);
  return (
    <div className="flex flex-col gap-6">
      <HomeHeader />
      {/* Training von gestern nicht gespeichert → zuerst fragen */}
      <StaleSessionCard />
      {/* Termin bestätigen betrifft heute direkt → vor dem Plan */}
      <ConfirmPlanned />
      {/* Heute – die Hauptaktion steht oben (Hick: eine klare Wahl statt vieler gleichrangiger Karten) */}
      <div className="flex flex-col gap-3">
        <DayPicker plan={plan} selected={day} onSelect={setDay} />
      </div>
      <SwipeDays plan={plan} day={day} onDay={setDay} />
      {/* Hinweise – nur wenn es etwas zu tun gibt, unterhalb des Plans */}
      <BackupReminder />
      <WrappedCard placement="top" />
      {/* Diese Woche */}
      <WeekCard plan={plan} />
      <RecentWorkouts />
      {/* Mehr (eingeklappt) */}
      <MoreOverview />
    </div>
  );
}
