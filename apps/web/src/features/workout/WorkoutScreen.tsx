import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { queries } from '../../api';
import { ButtonLink } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { useExercisesById } from '../exercises/useExercisesById';
import { ActiveWorkout } from './ActiveWorkout';
import { EndedWorkout } from './EndedWorkout';

/** The workout in progress. */
export function WorkoutScreen() {
  const { t } = useTranslation();
  const current = useQuery(queries.currentWorkout);
  const exercises = useExercisesById();
  /** The one that was in progress when the screen opened; it can end on another phone. */
  const [openedId, setOpenedId] = useState<string>();
  if (current.data && openedId === undefined) setOpenedId(current.data.id);

  if (exercises.data) {
    if (current.data && (openedId === undefined || current.data.id === openedId)) {
      return <ActiveWorkout workout={current.data} exercises={exercises.data} />;
    }
    if (openedId !== undefined) return <EndedWorkout id={openedId} exercises={exercises.data} />;
  }
  const failed = [current, exercises].filter((query) => query.isError && !query.data);
  if (failed.length > 0) {
    return (
      <Page title={t('workout.title')} hideTitle back="/">
        <ErrorNotice
          error={failed[0].error}
          onRetry={() => failed.forEach((query) => void query.refetch())}
          retrying={failed.some((query) => query.isFetching)}
        />
      </Page>
    );
  }
  // A null from before may be older than the workout.
  if (current.data !== null || current.isFetching) {
    return (
      <Page title={t('workout.title')} hideTitle back="/">
        <Loading />
      </Page>
    );
  }
  return (
    <Page
      title={t('workout.none')}
      floor={
        <ButtonLink variant="primary" to="/">
          {t('workout.goHome')}
        </ButtonLink>
      }
    >
      <p>{t('workout.noneText')}</p>
    </Page>
  );
}
