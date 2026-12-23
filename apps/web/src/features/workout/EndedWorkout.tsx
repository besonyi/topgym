import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExerciseSummary, WorkoutView } from '@topgym/shared';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { hasCode, queries, queryKeys } from '../../api';
import { ButtonLink } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { usePendingSets } from './personSets';
import { useRest } from './restTimer';
import { UnsavedSets } from './UnsavedSets';

interface EndedWorkoutProps {
  id: string;
  exercises: Map<string, ExerciseSummary>;
}

/** The workout that was open here was ended somewhere else. Sets that are still unsaved can be saved into it. */
export function EndedWorkout({ id, exercises }: EndedWorkoutProps) {
  const { t } = useTranslation();
  const { data: workout, error, isFetching, refetch } = useQuery(queries.workout(id));
  const saving = usePendingSets(id);
  const client = useQueryClient();
  const isInProgress = workout?.finishedAt === null;
  // It could not be told before, for want of an answer: then this screen is not the right one.
  useEffect(() => {
    if (isInProgress) void client.invalidateQueries({ queryKey: queryKeys.currentWorkout });
  }, [client, isInProgress]);
  const { stopFor } = useRest();
  const isGone = hasCode(error, 'not_found');
  const isOver = isGone || Boolean(workout?.finishedAt);
  useEffect(() => {
    if (isOver) stopFor(id);
  }, [id, isOver]);
  const unsaved = (blocks?: Pick<WorkoutView, 'blocks'>) => (
    <UnsavedSets workout={blocks} exercises={exercises} saving={saving} />
  );

  if (isGone) {
    return (
      <Page
        title={t('workout.goneTitle')}
        floor={
          <ButtonLink variant="primary" to="/">
            {t('workout.goHome')}
          </ButtonLink>
        }
      >
        <p>{t('workout.goneText')}</p>
        {unsaved({ blocks: [] })}
      </Page>
    );
  }
  if (!workout?.finishedAt) {
    return (
      <Page title={t('workout.title')} hideTitle back="/">
        {unsaved()}
        {error ? <ErrorNotice error={error} onRetry={() => void refetch()} retrying={isFetching} /> : <Loading />}
      </Page>
    );
  }
  return (
    <Page
      title={t('workout.finishedTitle')}
      floor={
        <>
          <ButtonLink variant="primary" to={`/history/${id}`}>
            {t('workout.see')}
          </ButtonLink>
          <ButtonLink to="/">{t('workout.goHome')}</ButtonLink>
        </>
      }
    >
      <p>{t('workout.finishedText')}</p>
      {unsaved(workout)}
    </Page>
  );
}
