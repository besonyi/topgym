import { useQuery } from '@tanstack/react-query';
import { MAX_SETS_PER_BLOCK, type ExerciseSummary, type WorkoutBlockView, type WorkoutView } from '@topgym/shared';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useParams } from 'react-router';
import { hasCode, queries } from '../../api';
import { ButtonLink } from '../../components/Button';
import { PlusIcon } from '../../components/icons';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { formatSpan } from '../../format';
import { useExercisesById } from '../exercises/useExercisesById';
import { NotFound } from '../Problems';
import { FinishSummary } from '../workout/FinishSummary';
import { LoggedSet, setNames } from '../workout/LoggedSet';
import { prefillNext } from '../workout/prefill';
import { nextPosition, workingSets } from '../workout/progress';
import { CorrectionSheet, type Correction } from './CorrectionSheet';
import styles from './history.module.css';

/** The state of a link to a past workout: where its Back leads, if not to the list of all. */
export interface BackTo {
  back: string;
}

/** `/history/:id`: a finished workout, right after finishing it or later. */
export function PastWorkout() {
  const { id } = useParams();
  return <OnePastWorkout key={id} id={id!} />;
}

function OnePastWorkout({ id }: { id: string }) {
  const { t } = useTranslation();
  const back = (useLocation().state as BackTo | null)?.back ?? '/history';
  const workout = useQuery(queries.workout(id));
  const exercises = useExercisesById();
  // Asking for the summary of a workout in progress would finish it.
  const summary = useQuery({ ...queries.finishSummary(id), enabled: Boolean(workout.data?.finishedAt) });

  if (hasCode(workout.error, 'not_found')) return <NotFound />;
  const waitingFor = [workout, exercises];
  const failed = waitingFor.filter(({ data, isError }) => !data && isError);
  if (!workout.data || !exercises.data) {
    return (
      <Page title={t('history.title')} hideTitle back={back}>
        {failed.length === 0 ? (
          <Loading />
        ) : (
          <ErrorNotice
            error={failed[0].error}
            onRetry={() => failed.forEach((query) => void query.refetch())}
            retrying={failed.some((query) => query.isFetching)}
          />
        )}
      </Page>
    );
  }

  const title = workout.data.name || t('home.oneOff');
  if (!isFinished(workout.data)) {
    return (
      <Page
        title={title}
        back={back}
        floor={
          <ButtonLink variant="primary" to="/workout">
            {t('home.continue')}
          </ButtonLink>
        }
      >
        <p>{t('history.inProgress')}</p>
      </Page>
    );
  }
  // From before a correction, and what that changed could not be loaded.
  const isOutdated = summary.isError && summary.data && !hasSameSets(summary.data.workout, workout.data);
  // Only in its own place: the sets stay, with a sheet that may be open on them.
  let instead: ReactNode;
  if (summary.isPending) instead = <Loading />;
  else if (isOutdated || !summary.data) {
    instead = <ErrorNotice error={summary.error} onRetry={() => void summary.refetch()} retrying={summary.isFetching} />;
  }
  return (
    <Page
      title={title}
      back={back}
      floor={
        <ButtonLink variant="primary" to="/">
          {t('summary.done')}
        </ButtonLink>
      }
    >
      <p className={styles.when}>{formatSpan(workout.data.startedAt, workout.data.finishedAt)}</p>
      <FinishSummary
        workout={workout.data}
        summary={isOutdated ? undefined : summary.data}
        exercises={exercises.data}
        instead={instead}
      />
      <PastSets workout={workout.data} exercises={exercises.data} />
    </Page>
  );
}

const isFinished = (workout: WorkoutView): workout is WorkoutView & { finishedAt: string } =>
  workout.finishedAt !== null;

const hasSameSets = (one: WorkoutView, other: WorkoutView): boolean =>
  JSON.stringify(one.blocks.map(({ sets }) => sets)) === JSON.stringify(other.blocks.map(({ sets }) => sets));

interface PastSetsProps {
  workout: WorkoutView;
  exercises: Map<string, ExerciseSummary>;
}

/** Each exercise with its sets as they were done; a tap on one corrects it. */
function PastSets({ workout, exercises }: PastSetsProps) {
  const { t } = useTranslation();
  const [correction, setCorrection] = useState<Correction | null>(null);
  /** For each block, the id made for a set that is being added, until it is known to be there. */
  const newIds = useRef(new Map<string, string>());

  const open = (block: WorkoutBlockView, exercise: ExerciseSummary, given: Pick<Correction, 'title' | 'set' | 'isNew'>) =>
    setCorrection({ ...given, workoutId: workout.id, block, exercise });
  const add = (block: WorkoutBlockView, exercise: ExerciseSummary) => {
    const made = newIds.current.get(block.id);
    // Its answer was lost, but it was saved after all: this is another one.
    const id = made && !block.sets.some((set) => set.id === made) ? made : crypto.randomUUID();
    newIds.current.set(block.id, id);
    const set = { id, position: nextPosition(block), ...prefillNext(block, exercise), warmUp: false };
    open(block, exercise, { title: t('set.number', { number: workingSets(block).length + 1 }), set, isNew: true });
  };

  return (
    <>
      {workout.blocks.map((block) => {
        const exercise = exercises.get(block.exerciseId);
        const name = exercise?.nameEn ?? t('editor.unknownExercise');
        const names = setNames(t, block.sets);
        return (
          <section key={block.id} className={styles.section}>
            <h2>{name}</h2>
            {(block.sets.length === 0 || !exercise) && (
              <p className="quiet">{t('history.sets', { count: block.sets.length })}</p>
            )}
            {exercise && (
              <ul className={styles.sets} aria-label={name}>
                {block.sets.map((set, at) => (
                  <LoggedSet
                    key={set.id}
                    set={set}
                    name={names[at]}
                    exercise={exercise}
                    onOpen={() => open(block, exercise, { title: names[at], set, isNew: false })}
                  />
                ))}
                {block.sets.length < MAX_SETS_PER_BLOCK && (
                  <li>
                    <button
                      type="button"
                      className={styles.add}
                      aria-label={t('history.addTo', { name })}
                      onClick={() => add(block, exercise)}
                    >
                      <PlusIcon />
                      {t('history.add')}
                    </button>
                  </li>
                )}
              </ul>
            )}
          </section>
        );
      })}
      {correction && <CorrectionSheet key={correction.set.id} {...correction} onClose={() => setCorrection(null)} />}
    </>
  );
}
