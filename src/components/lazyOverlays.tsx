import { Suspense, lazy, type ComponentProps } from 'react';
import type { SessionComplete as SC } from './SessionComplete';

/** Große Vollbild-Ansichten erst laden, wenn sie gebraucht werden (kleinere Startdatei) */
const SessionCompleteImpl = lazy(() => import('./SessionComplete').then((m) => ({ default: m.SessionComplete })));

export function LazySessionComplete(props: ComponentProps<typeof SC>) {
  return (
    <Suspense fallback={null}>
      <SessionCompleteImpl {...props} />
    </Suspense>
  );
}
