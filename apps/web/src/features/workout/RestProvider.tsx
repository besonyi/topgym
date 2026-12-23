import { useEffect, useState, type ReactNode } from 'react';
import { useUnsavedWork } from '../../unsavedWork';
import { Bell } from './bell';
import { RestContext, type Rest } from './restTimer';

/** How late the sound may come. After more than this the phone was locked, and it would only startle. */
const LATE_MS = 1000;

/**
 * Runs the rest of the signed-in person on every screen, not only on that of the workout. It is kept
 * with what is unsaved, because it is in no other place either when the sign-in ends.
 */
export function RestProvider({ children }: { children: ReactNode }) {
  const [left, keep] = useUnsavedWork<Rest>('rest');
  const [rest, setRest] = useState(left);
  const [bell] = useState(() => new Bell());
  useEffect(() => keep(rest), [keep, rest]);

  useEffect(() => {
    if (!rest || rest.isOver) return;
    // Looks at the clock each time: a timeout stands still while the phone is locked.
    const look = () => {
      const late = Date.now() - rest.endsAt;
      if (late < 0) return;
      setRest({ ...rest, isOver: true });
      if (late <= LATE_MS && document.visibilityState === 'visible') bell.ring();
    };
    const timer = setInterval(look, 250);
    return () => clearInterval(timer);
  }, [bell, rest]);

  const controls = {
    rest,
    start: (workoutId: string, seconds: number) =>
      setRest(seconds > 0 ? { workoutId, endsAt: Date.now() + seconds * 1000, isOver: false } : undefined),
    add: (seconds: number) => {
      const endsAt = (rest?.endsAt ?? 0) + seconds * 1000;
      setRest(rest && endsAt > Date.now() ? { ...rest, endsAt } : undefined);
    },
    stop: () => setRest(undefined),
    stopFor: (workoutId: string) => setRest((now) => (now?.workoutId === workoutId ? undefined : now)),
    wakeBell: () => bell.wake(),
  };
  return <RestContext value={controls}>{children}</RestContext>;
}
