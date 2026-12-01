// Test-Profil für die bestehenden Szenario- und Regressionstests.
// Die App startet seit der Überarbeitung mit neutralen Standardwerten (gleiche Prioritäten, 3×/Woche, 60 min …).
// Die älteren Tests wurden für ein konkretes Trainingsprofil geschrieben (Arm-Prioritäten, 2×/Woche, 90 min,
// Mi–So, 7,5-kg-Hantel, 2,5-kg-Beinmaschinen, kein Reverse Butterfly). Dieses Profil wird hier ausdrücklich gesetzt,
// damit die Tests weiterhin genau diese Szenarien prüfen – es ist KEIN Standard der App.
import { defaultData as neutralDefault } from '../src/lib/store';
import type { AppData } from '../src/lib/types';

export function defaultData(): AppData {
  const d = neutralDefault();
  d.profile.priorities = ['biceps', 'triceps', 'sideDelts', 'chest', 'back', 'rearDelts', 'legs', 'absCalves'];
  d.profile.priorityTies = [];
  d.profile.experience = 'advanced';
  Object.assign(d.settings, { preferredDays: [3, 4, 5, 6, 0], sessionsPerWeek: 2, defaultMinutes: 90, autoMinutes: false, homeDumbbell: 7.5 });
  d.settings.targets = { ...d.settings.targets, kcalMin: 2800, kcalMax: 3000, protein: 150 };
  d.exercises = d.exercises.map((e) =>
    ['leg-extension', 'seated-leg-curl', 'leg-press'].includes(e.id) ? { ...e, increment: 2.5 } : e.id === 'reverse-butterfly' ? { ...e, locked: true } : e,
  );
  return d;
}
