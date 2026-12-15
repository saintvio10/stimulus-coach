import { useLocalizeFoodImages } from './lib/foodImages';
import { SLIDE, useScrollHide, useScrollHideListener } from './lib/scrollHide';
import { StickyBar } from './components/StickyBar';
import { Dumbbell, Gauge, LayoutGrid, LineChart, UserRound, Utensils } from 'lucide-react';
import { useStore } from './lib/store';
import { useCompletion, useFocusNav, useRouter, useSearch, useToast, type Route } from './lib/hooks';
import { cn } from './lib/utils';
import { Toast } from './components/ui';
import { RestTimer } from './components/RestTimer';
import Dashboard from './pages/Dashboard';
import { useSupabaseAutoSync } from './lib/sync';
import { Logo } from './components/Logo';
import { StartScreen, shouldAutoOpen, useStartScreen } from './components/StartScreen';
import { DemoBanner, SaveErrorBanner, ReadOnlyOverlay } from './components/StatusBanners';
import { SearchSheet } from './components/Search';
import type { AppData } from './lib/types';
import { Suspense, lazy, useEffect } from 'react';
// Analyse, Rückblicke, Katalog und Wissen erst bei Bedarf laden (kleinerer Start; Training/Heute/Essen bleiben sofort da)
const HAS_VT = typeof document !== 'undefined' && 'startViewTransition' in document;
// auch Training, Essen und Profil erst beim Öffnen (aus dem Offline-Speicher in Millisekunden da) – Heute startet sofort
const Training = lazy(() => import('./pages/Training'));
const NutritionPage = lazy(() => import('./pages/Nutrition'));
const ProfilePage = lazy(() => import('./pages/Profile'));
const CalendarPage = lazy(() => import('./pages/Calendar'));
const ExercisesPage = lazy(() => import('./pages/Exercises'));
const MusclesPage = lazy(() => import('./pages/Muscles'));
const ProgressPage = lazy(() => import('./pages/Progress'));
const SciencePage = lazy(() => import('./pages/Science'));
const StatsPage = lazy(() => import('./pages/Stats'));
const WeekReviewPage = lazy(() => import('./pages/WeekReview'));
import { useTheme } from './lib/theme';
import { LazySessionComplete as SessionComplete } from './components/lazyOverlays';
import { PRCelebration } from './components/PRCelebration';
import { SetPopup } from './components/SetPopup';

/**
 * Navigation in 5 Bereichen. Analyse und Profil fassen mehrere Seiten zusammen (Reiter oben);
 * die einzelnen Routen bleiben erhalten (Links wie „zur Muskelanalyse“ funktionieren weiter).
 */
type GroupId = 'heute' | 'training' | 'essen' | 'analyse' | 'profil';
const GROUPS: { id: GroupId; label: string; icon: typeof Gauge; routes: { id: Route; label: string }[] }[] = [
  // fünf Tabs (tab-bars.md › Best practices: wenige Tabs, kein „Mehr“-Tab) – der Kalender gehört zur Tagesplanung
  {
    id: 'heute',
    label: 'Heute',
    icon: LayoutGrid,
    routes: [
      { id: 'uebersicht', label: 'Heute' },
      { id: 'kalender', label: 'Kalender' },
    ],
  },
  { id: 'training', label: 'Training', icon: Dumbbell, routes: [{ id: 'training', label: 'Training' }] },
  { id: 'essen', label: 'Essen', icon: Utensils, routes: [{ id: 'ernaehrung', label: 'Ernährung' }] },
  {
    id: 'analyse',
    label: 'Analyse',
    icon: LineChart,
    routes: [
      { id: 'muskeln', label: 'Muskeln' },
      { id: 'fortschritt', label: 'Fortschritt' },
      { id: 'statistik', label: 'Statistik' },
      { id: 'rueckblick', label: 'Woche' },
    ],
  },
  {
    id: 'profil',
    label: 'Profil',
    icon: UserRound,
    routes: [
      { id: 'profil', label: 'Einstellungen' },
      { id: 'uebungen', label: 'Übungen' },
      { id: 'wissenschaft', label: 'Wissenschaft' },
    ],
  },
];
const groupOf = (r: Route) => GROUPS.find((g) => g.routes.some((x) => x.id === r)) ?? GROUPS[0];
const LAST_KEY = 'stimulus-nav-last';
const lastRoutes = (): Partial<Record<GroupId, Route>> => {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}');
  } catch {
    return {};
  }
};

export default function App() {
  const hydrated = useStore((s) => s.hydrated);
  const active = useStore((s) => s.sessions.some((x) => x.status === 'active'));
  const nutritionEnabled = useStore((s) => s.settings.nutritionEnabled);
  const { route, go } = useRouter();
  const focusNav = useFocusNav((x) => x.show);
  const toast = useToast((s) => s.msg);
  const toastAction = useToast((s) => s.action);
  const searchOpen = useSearch((x) => x.open);
  const setSearchOpen = useSearch((x) => x.set);
  const start = useStartScreen();
  useSupabaseAutoSync();
  useLocalizeFoodImages();
  useScrollHideListener();
  const barsHidden = useScrollHide((x) => x.hidden);
  const theme = useTheme();
  useEffect(() => {
    if (hydrated && start.open === null) start.set(shouldAutoOpen(useStore.getState() as unknown as AppData));
    if (!hydrated) return;
    useStore.getState().runAdaptation();
    // Speicher als dauerhaft markieren (verhindert automatisches Löschen durch den Browser, v. a. auf iOS)
    try {
      navigator.storage?.persist?.().catch(() => {});
    } catch {
      /* ignore */
    }
    // App wird aus dem Hintergrund geholt (z. B. am nächsten Tag): neuen Tag erkennen und Verfügbarkeit erneut abfragen
    const onWake = () => {
      if (document.visibilityState !== 'visible') return;
      const d = useStore.getState() as unknown as AppData;
      if (shouldAutoOpen(d)) useStartScreen.getState().set(true);
      useStore.setState({}); // Neuberechnung mit aktuellem Datum anstoßen
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [hydrated]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!hydrated)
    return (
      <div className="grid min-h-screen place-items-center">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-muted border-t-transparent" />
      </div>
    );

  const group = groupOf(route);
  const subRoutes = group.routes.filter((r) => r.id !== 'ernaehrung' || nutritionEnabled);
  // zuletzt besuchte Seite je Bereich merken – „Analyse“ öffnet wieder dort, wo man war
  try {
    const l = lastRoutes();
    if (l[group.id] !== route) localStorage.setItem(LAST_KEY, JSON.stringify({ ...l, [group.id]: route }));
  } catch {
    /* ignore */
  }
  const openGroup = (g: (typeof GROUPS)[number]) => {
    if (focusNav) useFocusNav.getState().close?.();
    const last = lastRoutes()[g.id];
    const ok = last && g.routes.some((r) => r.id === last) && (last !== 'ernaehrung' || nutritionEnabled);
    // „Heute“ öffnet immer die Tagesübersicht; andere Bereiche dort, wo man zuletzt war
    go(g.id === group.id || g.id === 'heute' ? g.routes[0].id : ok ? last! : g.routes[0].id);
  };
  const Page = {
    uebersicht: Dashboard,
    training: Training,
    kalender: CalendarPage,
    uebungen: ExercisesPage,
    muskeln: MusclesPage,
    fortschritt: ProgressPage,
    ernaehrung: NutritionPage,
    profil: ProfilePage,
    wissenschaft: SciencePage,
    statistik: StatsPage,
    rueckblick: WeekReviewPage,
  }[route];

  return (
    // key: beim Wechsel Hell/Dunkel neu aufbauen, damit Bilder und Videos die passende Variante laden
    <div className="min-h-screen" key={theme}>
      {/* Desktop-Seitenleiste */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line/[0.06] bg-bg px-4 py-6 lg:flex">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <Logo />
          <div>
            <div className="text-[calc(15px*var(--dt))] font-semibold tracking-tight">Stimulus</div>
            <div className="text-[calc(11px*var(--dt))] text-muted">Adaptiver Hypertrophie-Coach</div>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5">
          {GROUPS.map((g) => (
            <button
              key={g.id}
              onClick={() => openGroup(g)}
              className={cn(
                'flex h-10 items-center gap-3 rounded-xl px-3 text-[calc(14px*var(--dt))] font-medium transition',
                group.id === g.id ? 'bg-raised text-fg' : 'text-muted hover:bg-surface hover:text-fg',
              )}
            >
              <g.icon size={18} strokeWidth={1.8} />
              {g.label}
              {g.id === 'training' && active && <span className="ml-auto h-2 w-2 rounded-full bg-rec-green" />}
            </button>
          ))}
        </nav>
      </aside>

      <div className="lg:pl-64">
      <main className="safe-t mx-auto max-w-5xl pb-[calc(96px+env(safe-area-inset-bottom,0px))] pl-[max(16px,env(safe-area-inset-left,0px))] pr-[max(16px,env(safe-area-inset-right,0px))] pt-4 sm:pt-6 lg:px-10 lg:pb-16">
        {/* auf der Tagesübersicht keine Reiterleiste (Kalender über das Kalender-Symbol); im Kalender zurück zu „Heute“ */}
        {subRoutes.length > 1 && route !== 'uebersicht' && (
          <StickyBar className="mb-3 py-1.5" testId="subtabs-bar">
          {/* py/-my: Platz für die unsichtbare 44-pt-Tippfläche, die sonst vom Scroll-Container abgeschnitten würde */}
          <div className="scroll-x -mx-4 -my-1 flex gap-1.5 px-4 py-1 sm:mx-0 sm:px-0" role="tablist" aria-label={group.label} data-testid="subtabs">
            {subRoutes.map((r) => (
              <button
                key={r.id}
                role="tab"
                aria-selected={route === r.id}
                onClick={() => go(r.id)}
                className={cn('h-9 shrink-0 rounded-full px-4 text-[calc(13.5px*var(--dt))] font-medium transition', route === r.id ? 'bg-fg text-bg' : 'bg-raised text-muted hover:text-fg')}
              >
                {r.label}
              </button>
            ))}
          </div>
          </StickyBar>
        )}
        <SaveErrorBanner />
        <DemoBanner />
        <ReadOnlyOverlay />
        {/* mit View Transitions übernimmt der Browser den Übergang – sonst kurzes Einblenden */}
        <div key={route} className={HAS_VT ? undefined : 'animate-fade-up'}>
          <Suspense
            fallback={
              // Platzhalter in Form der Seite statt „Lädt …“
              <div className="flex flex-col gap-4 pt-2" aria-busy="true" aria-label="Lädt" data-testid="page-skeleton">
                <div className="skeleton h-4 w-24" />
                <div className="skeleton h-8 w-48" />
                <div className="skeleton h-40 w-full" />
                <div className="grid grid-cols-2 gap-3">
                  <div className="skeleton h-24" />
                  <div className="skeleton h-24" />
                </div>
                <div className="skeleton h-56 w-full" />
              </div>
            }
          >
            <Page />
          </Suspense>
        </div>
      </main>
      </div>

      {/* Mobile: schwebende Navigationsleiste */}
      <nav
        style={{ viewTransitionName: 'nav' }}
        data-testid="bottom-nav"
        data-hidden={barsHidden && !focusNav ? 'true' : 'false'}
        className={cn(
          // weicher Übergang am unteren Rand, wo der Inhalt unter die schwebende Leiste läuft
          "pointer-events-none fixed inset-x-0 bottom-0 flex justify-center before:pointer-events-none before:absolute before:inset-x-0 before:bottom-0 before:-z-10 before:h-24 before:bg-gradient-to-t before:from-bg/85 before:to-transparent before:content-[''] pb-[calc(env(safe-area-inset-bottom,0px)+10px)] pl-[max(16px,env(safe-area-inset-left,0px))] pr-[max(16px,env(safe-area-inset-right,0px))] lg:hidden",
          SLIDE,
          focusNav ? 'z-[75] animate-fade-up' : 'z-30',
          barsHidden && !focusNav && 'translate-y-[calc(100%+16px)] scale-95 opacity-0',
        )}
      >
        {/* Tab-Leiste wie in iOS: Symbol + einwortige Beschriftung (tab-bars.md › Include tab labels), schwebende Kapsel */}
        <div className="pointer-events-auto flex w-full max-w-[360px] items-stretch rounded-full border border-line/10 bg-surface/80 p-1 shadow-[0_12px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl">
          {GROUPS.map((g) => {
            const on = group.id === g.id;
            return (
              <button
                key={g.id}
                onClick={() => openGroup(g)}
                aria-label={g.label}
                aria-current={on ? 'page' : undefined}
                className={cn(
                  'relative flex h-[54px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full transition active:scale-95',
                  on ? 'bg-fg/[0.12] text-fg' : 'text-muted hover:text-fg',
                )}
              >
                <g.icon size={22} strokeWidth={on ? 2.2 : 1.8} />
                <span className={cn('text-[calc(11px*var(--dt))] leading-none', on ? 'font-semibold' : 'font-medium')}>{g.label}</span>
                {g.id === 'training' && active && <span className="absolute right-[calc(50%-17px)] top-2 h-2 w-2 rounded-full bg-rec-green ring-2 ring-surface" />}
              </button>
            );
          })}
        </div>
      </nav>

      <RestTimer />
      <CompletionHost />
      <PRCelebration />
      <SetPopup />
      <SearchSheet open={searchOpen} onClose={() => setSearchOpen(false)} />
      {start.open && <StartScreen onClose={() => start.set(false)} />}
      <Toast
        message={toast}
        action={toastAction}
        onAction={() => {
          toastAction?.run();
          useToast.getState().hide();
        }}
      />
    </div>
  );
}

export { Logo };

function CompletionHost() {
  const { sessionId, prs, close } = useCompletion();
  const session = useStore((s) => s.sessions.find((x) => x.id === sessionId));
  if (!sessionId || !session) return null;
  return <SessionComplete session={session} prs={prs.length ? prs : undefined} onClose={close} />;
}
