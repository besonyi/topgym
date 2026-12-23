import { useQuery } from '@tanstack/react-query';
import type { WorkoutView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { queries } from '../../api';
import { Button, ButtonLink } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { Row, Rows } from '../../components/Row';
import { useExercisesById } from '../exercises/useExercisesById';
import { UnsavedNotes } from '../workout/UnsavedNotes';
import { InProgress } from './InProgress';
import { NextWorkout } from './NextWorkout';
import { nextWorkout } from './upcoming';
import { NoProgram } from './NoProgram';
import { SkipSheet } from './SkipSheet';
import { useStartWorkout } from './useStartWorkout';
import styles from './Home.module.css';

/** What to do next: go on with the workout in progress, or start one. */
export function Home() {
  const { t } = useTranslation();
  const programs = useQuery(queries.programs);
  const current = useQuery(queries.currentWorkout);
  const exercises = useExercisesById();
  const start = useStartWorkout();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [skipping, setSkipping] = useState(false);
  /** Why the last skip did not happen, once its question is closed. */
  const [skipError, setSkipError] = useState<unknown>(null);

  const failed = [programs, current].filter((query) => query.isError);
  const reload = failed.length > 0 && (
    <ErrorNotice
      error={failed[0].error}
      onRetry={() => failed.forEach((query) => void query.refetch())}
      retrying={failed.some((query) => query.isFetching)}
    />
  );
  if (!programs.data || current.data === undefined) {
    return (
      <Page title={t('tabs.home')} hideTitle floor={reload || undefined}>
        <UnsavedNotes />
        {!reload && <Loading />}
      </Page>
    );
  }

  const workout: WorkoutView | null = current.data;
  const upcoming = programs.data.flatMap((program) => {
    // Its next planned workout is the one being done: the program moves on when that is finished.
    if (program.id === workout?.programId) return [];
    const next = nextWorkout(program);
    return next ? [{ program, ...next }] : [];
  });
  // With a workout in progress nothing else can be started, so nothing is chosen by itself.
  const chosen = upcoming.find(({ program }) => program.id === chosenId) ?? (workout ? undefined : upcoming[0]);
  // With one in progress they are only there to look at, so a second tap closes it again.
  const choose = (id: string) => setChosenId(workout && id === chosenId ? null : id);
  const problem = start.error ?? skipError;
  const askToSkip = () => {
    start.reset();
    setSkipError(null);
    setSkipping(true);
  };
  const startWith = (programId?: string) => {
    setSkipError(null);
    if (!start.isPending) start.mutate(programId ? { programId } : {});
  };

  const floor = (
    <>
      {reload || (problem ? <ErrorNotice error={problem} /> : null)}
      {workout && (
        <ButtonLink variant="primary" to="/workout">
          {t('home.continue')}
        </ButtonLink>
      )}
      {!workout && chosen && (
        <Button variant="primary" busy={start.isPending} onClick={() => startWith(chosen.program.id)}>
          {t('home.start', { name: chosen.planned.name })}
        </Button>
      )}
      {!workout && !chosen && (
        <ButtonLink variant="primary" to={programs.data.length > 0 ? '/programs' : '/programs/new'}>
          {programs.data.length > 0 ? t('home.chooseProgram') : t('home.createProgram')}
        </ButtonLink>
      )}
      {!workout && (
        <Button busy={start.isPending} onClick={() => startWith()}>
          {t('home.oneOff')}
        </Button>
      )}
    </>
  );

  return (
    <Page title={t('tabs.home')} hideTitle floor={floor}>
      <UnsavedNotes />
      {workout && <InProgress workout={workout} />}
      {workout && upcoming.length > 0 && <h2 className={styles.others}>{t('home.nextTitle')}</h2>}
      {!workout && upcoming.length === 0 && <NoProgram hasPrograms={programs.data.length > 0} />}
      {upcoming.map(({ program, planned, index }) => (
        <NextWorkout
          key={program.id}
          program={program}
          planned={planned}
          index={index}
          chosen={program.id === chosen?.program.id}
          onSkip={workout ? undefined : askToSkip}
          onChoose={workout || upcoming.length > 1 ? () => choose(program.id) : undefined}
          exercises={exercises.data}
          instead={
            exercises.isError && (
              <ErrorNotice
                error={exercises.error}
                onRetry={() => void exercises.refetch()}
                retrying={exercises.isFetching}
              />
            )
          }
        />
      ))}
      <Rows>
        <Row title={t('history.title')} to="/history" />
      </Rows>
      {skipping && chosen && (
        <SkipSheet
          program={chosen.program}
          planned={chosen.planned}
          onClose={() => setSkipping(false)}
          onOutdated={(error) => {
            setSkipping(false);
            setSkipError(error);
          }}
        />
      )}
    </Page>
  );
}
