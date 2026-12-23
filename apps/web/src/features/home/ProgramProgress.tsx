import type { ProgramView } from '@topgym/shared';
import styles from './ProgramProgress.module.css';

interface ProgramProgressProps {
  program: ProgramView;
  /** The place of the next planned workout in its week. */
  index: number;
  /** Whether the next one is lit. */
  lit: boolean;
}

/**
 * The whole program as a bar: a mark per week, with the current week opened into its planned
 * workouts. What is done is bright and the next one is lit. The week is also there as text.
 */
export function ProgramProgress({ program: { week, weeks, plannedWorkouts }, index, lit }: ProgramProgressProps) {
  const dense = weeks + plannedWorkouts.length > 24;
  return (
    <div className={`${styles.bar} ${dense ? styles.dense : ''}`} aria-hidden="true">
      {Array.from({ length: weeks }, (_, at) =>
        at + 1 === week ? (
          <span key={at} className={styles.current} style={{ flexGrow: Math.max(3, plannedWorkouts.length * 1.5) }}>
            {plannedWorkouts.map(({ id }, place) => (
              <i key={id} className={place < index ? styles.done : place === index && lit ? styles.next : ''} />
            ))}
          </span>
        ) : (
          <i key={at} className={at + 1 < week ? styles.done : ''} />
        ),
      )}
    </div>
  );
}
