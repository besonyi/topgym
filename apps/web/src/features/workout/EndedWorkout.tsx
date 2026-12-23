import { useQuery } from '@tanstack/react-query';
import type { ExerciseSummary } from '@topgym/shared';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { hasCode, queries } from '../../api';
import { ButtonLink } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { usePendingSets } from './pendingSets';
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
  const { stop } = useRest();
  useEffect(() => stop(), []);

  if (hasCode(error, 'not_found')) {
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
      </Page>
    );
  }
  if (!workout) {
    return (
      <Page title={t('workout.title')} hideTitle back="/">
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
      <UnsavedSets workout={workout} exercises={exercises} saving={saving} />
    </Page>
  );
}
