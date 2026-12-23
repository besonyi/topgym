import { useQuery } from '@tanstack/react-query';
import type { ExerciseHistoryEntry, ExerciseSummary } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { queries } from '../../api';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Row, Rows } from '../../components/Row';
import { formatDay, formatMoment, formatSet, formatWeight } from '../../format';
import styles from './history.module.css';
import type { BackTo } from './PastWorkout';
import { trendOf, type Trend } from './trend';
import { TrendLine } from './TrendLine';

/** How many workouts are listed at once. The trend always shows all of them. */
const STEP = 20;

/** What someone did of one exercise: the trend, then each workout. */
export function ExerciseHistory({ exercise }: { exercise: ExerciseSummary }) {
  const { t } = useTranslation();
  const { data: entries, error, isFetching, refetch } = useQuery(queries.exerciseHistory(exercise.id));
  const [limit, setLimit] = useState(STEP);
  if (!entries) {
    return error ? <ErrorNotice error={error} onRetry={() => void refetch()} retrying={isFetching} /> : <Loading />;
  }
  if (entries.length === 0) return <p>{t('exercise.empty')}</p>;
  return (
    <>
      <TrendSection trend={trendOf(entries, exercise)} />
      <section className={styles.section}>
        <h2>{t('exercise.history')}</h2>
        <Rows label={t('exercise.history')}>
          {entries.slice(0, limit).map((entry) => (
            <Entry key={entry.workoutId} entry={entry} exercise={exercise} />
          ))}
        </Rows>
        {limit < entries.length && <Button onClick={() => setLimit(limit + STEP)}>{t('exercises.more')}</Button>}
      </section>
    </>
  );
}

function Entry({ entry, exercise }: { entry: ExerciseHistoryEntry; exercise: ExerciseSummary }) {
  return (
    <Row
      title={formatMoment(entry.finishedAt)}
      detail={entry.sets.map((set) => formatSet(set, exercise)).join(', ')}
      to={`/history/${entry.workoutId}`}
      state={{ back: `/exercises/${exercise.id}` } satisfies BackTo}
    />
  );
}

/** The latest value in large, and with more than one workout the line that leads to it. */
function TrendSection({ trend: { kind, points, best } }: { trend: Trend }) {
  const { t } = useTranslation();
  const title = {
    weight: t('trend.weight'),
    added: t('trend.added'),
    help: t('trend.help'),
    reps: t('trend.reps'),
    seconds: t('trend.seconds'),
  }[kind];
  const format = (value: number): string => {
    if (kind === 'reps') return t('units.reps', { count: value });
    if (kind === 'seconds') return t('units.seconds', { value });
    // The title says what it is; only added weight has its plus, as everywhere.
    return kind === 'added' && value > 0 ? `+${formatWeight(value)}` : formatWeight(value);
  };
  const [first, last] = [points[0], points.at(-1)!];
  return (
    <section className={styles.section}>
      <h2>{title}</h2>
      <p className={styles.latest}>
        <span className="figure">{format(last.value)}</span>
        <span>{formatDay(last.finishedAt)}</span>
      </p>
      {kind === 'help' && <p className="quiet">{t('trend.lowerIsBetter')}</p>}
      {points.length > 1 && (
        <TrendLine
          points={points}
          label={t('trend.inWords', {
            title,
            firstDay: formatDay(first.finishedAt),
            first: format(first.value),
            best: format(best!),
            lastDay: formatDay(last.finishedAt),
            last: format(last.value),
          })}
          // Reps need no word beside every number.
          format={(value) => (kind === 'reps' ? String(value) : format(value))}
          formatDate={formatDay}
        />
      )}
    </section>
  );
}
