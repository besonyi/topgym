import type { WorkoutView } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { formatDay, formatTime } from '../../format';
import { withPending } from '../workout/pendingSets';
import { useUnsavedSets } from '../workout/personSets';
import styles from './Home.module.css';

/** The workout in progress, enough to recognise it. */
export function InProgress({ workout }: { workout: WorkoutView }) {
  const { t } = useTranslation();
  const time = formatTime(workout.startedAt);
  const isToday = new Date(workout.startedAt).toDateString() === new Date().toDateString();
  // As in the workout: a set counts from the moment it is logged.
  const pending = useUnsavedSets().find(({ workoutId }) => workoutId === workout.id)?.pending ?? [];
  const sets = withPending(workout, pending).blocks.reduce((sum, block) => sum + block.sets.length, 0);
  return (
    <section className={styles.lead}>
      <h2>{workout.name || t('home.oneOff')}</h2>
      <p>
        {isToday
          ? t('home.startedAt', { time })
          : t('home.startedOn', { date: `${formatDay(workout.startedAt)}, ${time}` })}
      </p>
      <p>{t('home.sets', { count: sets })}</p>
    </section>
  );
}
