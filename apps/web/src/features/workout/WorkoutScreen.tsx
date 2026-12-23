import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { queries } from '../../api';
import { ButtonLink } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { useExercisesById } from '../exercises/useExercisesById';
import { ActiveWorkout } from './ActiveWorkout';
import { EndedWorkout } from './EndedWorkout';

/** The workout in progress, or the one with the id in the address, which may be over. */
export function WorkoutScreen() {
  const { t } = useTranslation();
  const current = useQuery(queries.currentWorkout);
  const exercises = useExercisesById();
  const { id: askedId } = useParams();
  /** The one that was in progress when the screen opened; it can end on another phone. */
  const [openedId, setOpenedId] = useState<string>();
  if (openedId === undefined) {
    if (current.data && (!askedId || askedId === current.data.id)) setOpenedId(current.data.id);
    // Until the first answer is there, the one asked for can still be in progress.
    else if (askedId && !current.isFetching) setOpenedId(askedId);
  }

  if (exercises.data) {
    if (current.data && current.data.id === openedId) {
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
