import type { ExerciseSummary, WorkoutBlockView, WorkoutView } from '@topgym/shared';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { DotsIcon } from '../../components/icons';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import styles from './ActiveWorkout.module.css';
import { AddExercise } from './AddExercise';
import { AddExerciseSheet } from './AddExerciseSheet';
import { DiscardSheet } from './DiscardSheet';
import { ExerciseMenu } from './ExerciseMenu';
import { FinishSheet } from './FinishSheet';
import { LoggedSets } from './LoggedSets';
import { strayOf, withPending, type LoggedSet } from './pendingSets';
import { usePendingSets } from './personSets';
import { firstBlock, nextOpenBlock, setsLeft, workingSets } from './progress';
import { RestTimer } from './RestTimer';
import { useRest } from './restTimer';
import { SetEntry } from './SetEntry';
import { SetSheet } from './SetSheet';
import { SwapSheet } from './SwapSheet';
import { UnsavedSets } from './UnsavedSets';
import { useBlockChanges } from './useBlockChanges';
import { isAsked, useEndWorkout } from './useEndWorkout';
import { useSetEntry } from './useSetEntry';
import { useSettled } from './useSettled';
import { useWakeLock } from './useWakeLock';
import { WarmUpToggle } from './WarmUpToggle';
import { WorkoutHeader } from './WorkoutHeader';
import { WorkoutOverview } from './WorkoutOverview';

interface ActiveWorkoutProps {
  /** As the API has it. */
  workout: WorkoutView;
  exercises: Map<string, ExerciseSummary>;
}

/** An exercise at its place in the workout. Another phone can put another one there. */
type Place = Pick<WorkoutBlockView, 'id' | 'exerciseId'>;

/** What is open above the workout. What it is about stays the same, whatever changes below it. */
type Open =
  | { type: 'overview' | 'add' | 'finish' | 'discard' }
  | { type: 'menu' | 'swap'; place: Place }
  | { type: 'set'; set: LoggedSet; title: string };

export function ActiveWorkout({ workout: saved, exercises }: ActiveWorkoutProps) {
  const { t } = useTranslation();
  const saving = usePendingSets(saved.id);
  const changes = useBlockChanges(saved.id, saving);
  const { finish, discard } = useEndWorkout(saved.id, saving);
  const { rest, add: addRest, stop: stopRest, wakeBell } = useRest();
  const entry = useSetEntry(saved.id, saving);
  useWakeLock();

  const workout = withPending(saved, saving.pending);
  const { blocks } = workout;
  const [chosenId, setChosenId] = useState(() => firstBlock(workout)?.id);
  const block = blocks.find(({ id }) => id === chosenId) ?? firstBlock(workout);
  const [opened, setOpened] = useState<Open | null>(null);
  // A question about an exercise that is no longer there is not asked about the one there now.
  const isAbout = (place: Place) => place.id === block?.id && place.exerciseId === block.exerciseId;
  const open = opened && 'place' in opened && !isAbout(opened.place) ? null : opened;
  const isEntering = block !== undefined && entry.isEntering(block);
  const isSettled = useSettled(
    [open?.type, block?.id, block?.exerciseId, block?.sets.length, isEntering].join(' '),
  );
  const heading = useRef<HTMLHeadingElement>(null);
  /** Counts how often someone went to an exercise, after which reading starts at its name. */
  const [visits, setVisits] = useState(0);
  useEffect(() => {
    if (visits > 0) heading.current?.focus();
  }, [visits]);

  const nameOf = (exerciseId: string) => exercises.get(exerciseId)?.nameEn ?? t('editor.unknownExercise');
  const show = (type: Exclude<Open['type'], 'set'>) => {
    changes.reset();
    if (type !== 'menu' && type !== 'swap') setOpened({ type });
    else if (block) setOpened({ type, place: block });
  };
  const close = () => setOpened(null);
  const goTo = (id: string) => {
    setChosenId(id);
    entry.leave();
    setVisits((count) => count + 1);
    close();
  };
  const addExercise = async ({ id: exerciseId }: ExerciseSummary) => {
    const id = await changes.add(exerciseId, block ? blocks.indexOf(block) + 1 : 0);
    if (id) goTo(id);
  };
  const strays = saving.pending.filter((one) => strayOf(saved, one)).length;
  const askToFinish = () => {
    finish.reset();
    const isUnsaved = strays > 0 || saving.pending.some(({ state }) => state === 'failed');
    const isEmpty = blocks.every(({ sets }) => sets.length === 0);
    if (isUnsaved || isEmpty || setsLeft(workout) > 0) return show('finish');
    close();
    finish.mutate(undefined, {
      // The second one when the sets were deleted on another phone.
      onError: (error) => isAsked(error) && show('finish'),
    });
  };

  const title = workout.name || t('home.oneOff');
  // Everything about the set comes from when it was opened. If its exercise was changed since, it
  // cannot be saved in its place, and waits for a decision.
  const corrected = open?.type === 'set' && exercises.get(open.set.exerciseId);
  const correcting = open?.type === 'set' && corrected && (
    <SetSheet
      title={open.title}
      set={open.set}
      exercise={corrected}
      stepG={blocks.find(({ id, exerciseId }) => id === open.set.blockId && exerciseId === open.set.exerciseId)?.stepG}
      onClose={close}
      onSave={(values) => {
        saving.save({ ...open.set, ...values });
        close();
      }}
      onDelete={() => {
        saving.remove(open.set);
        close();
      }}
    />
  );
  // With a key, so that a sheet stays as it is when the screen below it becomes another.
  const sheets = (
    <Fragment key="sheets">
      {open?.type === 'overview' && (
        <WorkoutOverview
          title={title}
          workout={workout}
          exercises={exercises}
          currentId={block?.id}
          onClose={close}
          onGo={goTo}
          onAdd={() => show('add')}
          onFinish={askToFinish}
          onDiscard={() => show('discard')}
        />
      )}
      {open?.type === 'finish' && (
        <FinishSheet
          workout={workout}
          saving={saving}
          finish={finish}
          discard={discard}
          onClose={close}
        />
      )}
      {open?.type === 'discard' && (
        <DiscardSheet workout={workout} strays={strays} discard={discard} onClose={close} />
      )}
      {correcting}
    </Fragment>
  );
  const unsaved = (
    <UnsavedSets
      workout={saved}
      exercises={exercises}
      saving={saving}
      onAdd={(exerciseId, isNeeded) => changes.add(exerciseId, blocks.length, isNeeded)}
    />
  );
  const header = (
    <WorkoutHeader
      place={block && blocks.indexOf(block) + 1}
      count={blocks.length}
      onOpen={() => show('overview')}
    />
  );
  const exercise = block && exercises.get(block.exerciseId);
  if (!block || !exercise) {
    return (
      <Page title={t('workout.choose')} dense header={header}>
        {unsaved}
        <AddExercise changes={changes} onPick={(picked) => void addExercise(picked)} />
        {sheets}
      </Page>
    );
  }

  const done = workingSets(block).length;
  const next = nextOpenBlock(blocks, block.id);
  const nextName = next && nameOf(next.exerciseId);
  const form = entry.formOf(block, exercise);
  const doMain = () => {
    if (!isSettled()) return;
    if (isEntering) {
      if (entry.log(block, exercise, nextName === undefined ? undefined : { name: nextName })) setChosenId(next?.id);
    } else if (next) goTo(next.id);
    else askToFinish();
  };
  let main = form.warmUp ? t('set.logWarmUp') : t('set.log');
  if (!isEntering) main = next ? t('workout.next', { name: nextName }) : t('workout.finish');

  const floor = (
    <div className={styles.floor}>
      {rest?.workoutId === workout.id && <RestTimer rest={rest} onAdd={addRest} onStop={stopRest} />}
      {finish.isError && open === null && !isAsked(finish.error) && <ErrorNotice error={finish.error} />}
      <div className={isEntering ? styles.log : undefined}>
        {isEntering && (
          <WarmUpToggle
            isOn={form.warmUp}
            onChange={(warmUp) => isSettled() && entry.change(block, { ...form, warmUp })}
          />
        )}
        <Button variant="primary" busy={finish.isPending} onClick={doMain}>
          {main}
        </Button>
      </div>
    </div>
  );

  return (
    <Page title={title} hideTitle dense header={header} floor={floor} onTap={wakeBell}>
      {unsaved}
      {changes.error !== null && open === null && <ErrorNotice error={changes.error} />}
      <div className={styles.exercise}>
        <h2 ref={heading} tabIndex={-1}>
          {exercise.nameEn}
        </h2>
        <button
          type="button"
          aria-label={t('exerciseMenu.open', { name: exercise.nameEn })}
          onClick={() => show('menu')}
        >
          <DotsIcon />
        </button>
      </div>
      <LoggedSets
        block={block}
        exercise={exercise}
        states={saving.states}
        isEntering={isEntering}
        onOpen={({ loggedAt: _loggedAt, ...set }, name) =>
          setOpened({ type: 'set', title: name, set: { ...set, blockId: block.id, exerciseId: block.exerciseId } })
        }
      />
      <div ref={entry.content} className={styles.content}>
        {isEntering ? (
          <SetEntry
            block={block}
            exercise={exercise}
            form={form}
            errors={entry.errors}
            onChange={(changed) => entry.change(block, changed)}
          />
        ) : (
          <>
            <p className={styles.done}>
              {next ? t('workout.blockDone', { count: done, sets: block.target?.sets }) : t('workout.allDone')}
            </p>
            <Button onClick={() => entry.addSet(block)}>{t('workout.addSet')}</Button>
          </>
        )}
        {/* Nothing says when an exercise without a target is done. */}
        {!block.target && done > 0 && next && (
          <Button onClick={() => goTo(next.id)}>{t('workout.next', { name: nextName })}</Button>
        )}
        {!block.target && done > 0 && !next && (
          <div className={styles.goOn}>
            <Button onClick={() => show('add')}>{t('workout.addExercise')}</Button>
            <Button busy={finish.isPending} onClick={askToFinish}>
              {t('workout.finish')}
            </Button>
          </div>
        )}
      </div>
      <p role="status" className="visually-hidden">
        {entry.announcement}
      </p>
      <p role="status" className="visually-hidden">
        {rest?.isOver && t('rest.over')}
      </p>

      {sheets}
      {open?.type === 'menu' && (
        <ExerciseMenu
          block={block}
          name={exercise.nameEn}
          index={blocks.indexOf(block)}
          count={blocks.length}
          changes={changes}
          onClose={close}
          onSwap={() => show('swap')}
          onAdd={() => show('add')}
          onRemoved={() => {
            // Not one of another exercise that was here before; that still waits for a decision.
            saving.forget((set) => set.blockId === block.id && set.exerciseId === block.exerciseId);
            close();
          }}
        />
      )}
      {open?.type === 'swap' && (
        <SwapSheet
          workout={workout}
          block={block}
          name={exercise.nameEn}
          changes={changes}
          onClose={close}
          onAdd={(picked) => (picked ? void addExercise(picked) : show('add'))}
        />
      )}
      {open?.type === 'add' && (
        <AddExerciseSheet changes={changes} onPick={(picked) => void addExercise(picked)} onClose={close} />
      )}
    </Page>
  );
}
