import { useMemo, useState } from 'react';
import { ArrowUp, Clock, Search } from 'lucide-react';
import { useStore } from '../lib/store';
import { useToast } from '../lib/hooks';
import type { AppData, Session, SessionExercise } from '../lib/types';
import { busyAlternatives } from '../engine/alternatives';
import { adviseExercise } from '../engine/progression';
import { dateKey, fmtNum } from '../lib/utils';
import { ExerciseIcon } from './ExerciseAnimation';
import { Sheet } from './ui';

/** „Gerät besetzt“: später machen oder gleichwertige Alternative nur für heute – ohne die Übung zu pausieren */
export function BusySheet({ open, onClose, session, se, onOther, onDone }: { open: boolean; onClose: () => void; session: Session; se: SessionExercise; onOther?: () => void; /** nach Aktion; bei Tausch mit der uid der Zeile, in der die neue Übung steht */ onDone?: (uid?: string) => void }) {
  const s = useStore();
  const [showAll, setShowAll] = useState(false);
  const toast = useToast((t) => t.show);
  const cur = s.exercises.find((e) => e.id === se.exerciseId);
  const pain = s.checkIns[dateKey()]?.pain;
  const alts = useMemo(
    () => (open ? busyAlternatives(s as unknown as AppData, session, se, pain) : []),
    [open, s.exercises, s.sessions, session, se, pain], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const prior = useMemo(() => s.sessions.filter((x) => x.id !== session.id), [s.sessions, session.id]);
  if (!cur) return null;
  // offene Übungen aus dem Plan, die man stattdessen jetzt machen kann (in Plan-Reihenfolge)
  const others = session.exercises.filter((x) => x.uid !== se.uid && !x.skipped && x.sets.some((y) => !y.done));
  return (
    <Sheet open={open} onClose={onClose} title={`${cur.name}: Gerät besetzt`}>
      <div className="flex flex-col gap-3">
        <p className="text-[calc(13px*var(--dt))] text-muted">Nur für heute – {cur.name} bleibt in deinem Plan und kommt beim nächsten Mal wieder.</p>
        {others.length > 0 && (
          <>
            <div className="label px-1">Erst eine andere Übung aus deinem Plan</div>
            <p className="-mt-1.5 px-1 text-[calc(12px*var(--dt))] text-muted">Danach kommt {cur.name} direkt wieder dran – nicht erst am Ende.</p>
            {(showAll ? others : others.slice(0, 3)).map((o) => {
              const oex = s.exercises.find((e) => e.id === o.exerciseId);
              if (!oex) return null;
              const d = o.sets.filter((x) => x.done).length;
              return (
                <button
                  key={o.uid}
                  data-testid="busy-other"
                  onClick={() => {
                    // gewählte Übung vor die besetzte ziehen → Reihenfolge stimmt, besetzte Übung ist danach als Nächstes dran
                    s.moveExerciseBefore(session.id, o.uid, se.uid);
                    s.pickExercise(session.id, o.uid);
                    toast(`Erst ${oex.name} – danach ${cur.name}`);
                    onClose();
                    onDone?.(o.uid);
                  }}
                  className="flex items-center gap-3 rounded-2xl bg-raised px-3 py-2 text-left"
                >
                  <ExerciseIcon id={oex.id} pattern={oex.pattern} muscles={oex.muscles} size={38} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[calc(14px*var(--dt))] font-semibold">{oex.name}</span>
                    <span className="tnum block text-[calc(12px*var(--dt))] text-muted">
                      {d > 0 ? `${d} von ${o.sets.length} Sätzen erledigt` : `${o.sets.length} Sätze`}
                    </span>
                  </span>
                  <ArrowUp size={16} className="shrink-0 text-accent" />
                </button>
              );
            })}
            {others.length > 3 && !showAll && (
              <button onClick={() => setShowAll(true)} className="-mt-1 h-9 text-[calc(13px*var(--dt))] font-medium text-accent">
                Alle {others.length} offenen Übungen zeigen
              </button>
            )}
          </>
        )}
        {alts.length > 0 && <div className="label px-1 pt-1">Gleichwertig ersetzen</div>}
        {alts.map((a) => {
          const adv = adviseExercise(a.ex, prior, { settings: s.settings, checkIns: s.checkIns });
          return (
            <button
              key={a.ex.id}
              onClick={() => {
                const nu = s.swapExercise(session.id, se.uid, a.ex);
                s.patchExercise(session.id, nu, { reason: `Gerät besetzt (statt ${cur.name})` });
                toast(`Heute ${a.ex.name} statt ${cur.name}`);
                onClose();
                onDone?.(nu);
              }}
              className="flex items-center gap-3 rounded-2xl bg-raised px-3 py-2.5 text-left"
            >
              <ExerciseIcon id={a.ex.id} pattern={a.ex.pattern} muscles={a.ex.muscles} size={44} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[calc(14px*var(--dt))] font-semibold">{a.ex.name}</span>
                <span className="block text-[calc(12px*var(--dt))] leading-snug text-muted">{a.why}</span>
              </span>
              {a.known && adv.weight != null && <span className="tnum shrink-0 text-[calc(12.5px*var(--dt))] text-muted">{fmtNum(adv.weight)} kg</span>}
            </button>
          );
        })}
        {!alts.length && <p className="rounded-xl bg-raised px-3 py-2.5 text-[calc(13px*var(--dt))] text-muted">Keine gleichwertige Alternative gefunden (gesperrt, pausiert, heute schon im Plan oder belastet ein Gelenk mit Beschwerden).</p>}
        {others.length > 0 && (
          <button
            onClick={() => {
              s.deferExercise(session.id, se.uid);
              toast(`${cur.name} ans Ende verschoben`);
              onClose();
              onDone?.();
            }}
            className="flex h-10 items-center justify-center gap-2 rounded-full text-[calc(13px*var(--dt))] font-medium text-muted hover:text-fg"
          >
            <Clock size={15} /> {cur.name} ganz ans Ende verschieben
          </button>
        )}
        {onOther && (
        <button
          onClick={() => {
            onClose();
            onOther();
          }}
          className="flex h-11 items-center justify-center gap-2 rounded-full text-[calc(13.5px*var(--dt))] font-medium text-muted hover:text-fg"
        >
          <Search size={15} /> Andere Übung wählen
        </button>
        )}
      </div>
    </Sheet>
  );
}
