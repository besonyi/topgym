import { useInfiniteQuery } from '@tanstack/react-query';
import type { ListedWorkout } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { queries } from '../../api';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { Row, Rows } from '../../components/Row';
import { formatMoment } from '../../format';
import { workingSets } from '../workout/progress';

/** All finished workouts, newest first. */
export function WorkoutHistory() {
  const { t } = useTranslation();
  const finished = useInfiniteQuery(queries.finishedWorkouts);
  const { data, error, isFetching, isFetchNextPageError, hasNextPage, isFetchingNextPage } = finished;
  const workouts = data?.pages.flat();
  const detail = ({ finishedAt, blocks }: ListedWorkout) => {
    const count = blocks.reduce((sum, block) => sum + workingSets(block).length, 0);
    return `${formatMoment(finishedAt!)} · ${t('history.sets', { count })}`;
  };
  return (
    <Page title={t('history.title')} back="/">
      {!workouts && !error && <Loading />}
      {workouts?.length === 0 && <p>{t('history.empty')}</p>}
      {workouts && workouts.length > 0 && (
        <Rows label={t('history.title')}>
          {workouts.map((workout) => (
            <Row
              key={workout.id}
              title={workout.name || t('home.oneOff')}
              detail={detail(workout)}
              to={`/history/${workout.id}`}
            />
          ))}
        </Rows>
      )}
      {error && (
        <ErrorNotice
          error={error}
          onRetry={() => void (isFetchNextPageError ? finished.fetchNextPage() : finished.refetch())}
          retrying={isFetching}
        />
      )}
      {hasNextPage && !error && (
        <Button busy={isFetchingNextPage} onClick={() => void finished.fetchNextPage()}>
          {t('exercises.more')}
        </Button>
      )}
    </Page>
  );
}
