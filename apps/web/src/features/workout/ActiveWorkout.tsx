import type { ExerciseSummary, SetView, WorkoutBlockView, WorkoutView } from '@topgym/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hasCode } from '../../api';
import { Button } from '../../components/Button';
import { DotsIcon } from '../../components/icons';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { useFocusWrong } from '../../components/useFocusWrong';
import { takesWeight } from '../programs/blockForm';
import styles from './ActiveWorkout.module.css';
import { AddExercise } from './AddExercise';
import { AddExerciseSheet } from './AddExerciseSheet';
import { DiscardSheet } from './DiscardSheet';
import { ExerciseMenu } from './ExerciseMenu';
import { FinishSheet } from './FinishSheet';
import { LoggedSets } from './LoggedSets';
import { strayOf, usePendingSets, withPending, type PendingSet } from './pendingSets';
import { prefill } from './prefill';
import { firstBlock, isComplete, nextOpenBlock, nextPosition, setsLeft, workingSets } from './progress';
import { RestTimer } from './RestTimer';
import { useRest } from './restTimer';
import { SetEntry } from './SetEntry';
import { readSetForm, setFormOf, type SetErrors, type SetForm } from './setForm';
import { SetSheet } from './SetSheet';
import { SwapSheet } from './SwapSheet';
import { UnsavedSets } from './UnsavedSets';
import { useBlockChanges } from './useBlockChanges';
import { NotAllSaved, useEndWorkout } from './useEndWorkout';
import { useWakeLock } from './useWakeLock';
import { WarmUpToggle } from './WarmUpToggle';
import { WorkoutHeader } from './WorkoutHeader';
import { WorkoutOverview } from './WorkoutOverview';

interface ActiveWorkoutProps {
  /** As the API has it. */
  workout: WorkoutView;
  exercises: Map<string, ExerciseSummary>;
}

/** What is open above the workout. */
type Open =
  | { type: 'overview' | 'menu' | 'swap' | 'add' | 'finish' | 'discard' }
  | { type: 'set'; set: SetView; title: string };

/** How long the main button ignores the next tap: a finger that lands twice did one set. */
const SETTLE_MS = 600;

export function ActiveWorkout({ workout: saved, exercises }: ActiveWorkoutProps) {
  const { t } = useTranslation();
  const saving = usePendingSets(saved.id);
  const changes = useBlockChanges(saved.id, saving);
  const { finish, discard } = useEndWorkout(saved.id, saving);
  const { rest, start: startRest, add: addRest, stop: stopRest, wakeBell } = useRest();
  useWakeLock();

  const workout = withPending(saved, saving.pending);
  const { blocks } = workout;
  const [chosenId, setChosenId] = useState(() => firstBlock(workout)?.id);
  const block = blocks.find(({ id }) => id === chosenId) ?? firstBlock(workout);
  /** What was changed in the fields of an exercise and is not logged yet; see `formKey`. */
  const [typed, setTyped] = useState<Record<string, SetForm>>({});
  const [errors, setErrors] = useState<SetErrors>({});
  /** The exercise that gets a set more than its target asks for. */
  const [extraId, setExtraId] = useState<string>();
  const [open, setOpen] = useState<Open | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [content, focusWrong] = useFocusWrong<HTMLDivElement>();
  const tappedAt = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  /** Counts how often someone went to an exercise, after which reading starts at its name. */
  const [visits, setVisits] = useState(0);
  useEffect(() => {
    if (visits > 0) heading.current?.focus();
  }, [visits]);

  const nameOf = (exerciseId: string) => exercises.get(exerciseId)?.nameEn ?? t('editor.unknownExercise');
  const show = (type: Exclude<Open['type'], 'set'>) => {
    changes.reset();
    setOpen({ type });
  };
  const close = () => setOpen(null);
  const goTo = (id: string) => {
    setChosenId(id);
    setExtraId(undefined);
    setErrors({});
    setVisits((count) => count + 1);
    close();
  };
  const addExercise = async ({ id: exerciseId }: ExerciseSummary) => {
    const id = await changes.add(exerciseId, block ? blocks.indexOf(block) + 1 : 0);
    if (id) goTo(id);
  };
  const logElsewhere = async ({ set }: PendingSet) => {
    const other = blocks.find(({ exerciseId }) => exerciseId === set.exerciseId);
    const blockId = other?.id ?? (await changes.add(set.exerciseId, blocks.length));
    if (blockId) saving.save({ ...set, blockId, position: other ? nextPosition(other) : 0 });
  };
  const askToFinish = () => {
    finish.reset();
    const isUnsaved = saving.pending.some((one) => one.state === 'failed' || strayOf(saved, one));
    const isEmpty = blocks.every(({ sets }) => sets.length === 0);
    if (isUnsaved || isEmpty || setsLeft(workout) > 0) return show('finish');
    close();
    finish.mutate(undefined, {
      // The second one when the sets were deleted on another phone.
      onError: (error) => (error instanceof NotAllSaved || hasCode(error, 'empty_workout')) && show('finish'),
    });
  };

  const title = workout.name || t('home.oneOff');
  const sheets = (
    <>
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
      {open?.type === 'discard' && <DiscardSheet workout={workout} discard={discard} onClose={close} />}
    </>
  );
  const unsaved = (
    <UnsavedSets workout={saved} exercises={exercises} saving={saving} onLogElsewhere={(one) => void logElsewhere(one)} />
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
  const isEntering = !isComplete(block) || extraId === block.id;
  const next = nextOpenBlock(blocks, block.id);
  const weightIsOptional = takesWeight(exercise) && exercise.measure !== 'weight_reps';
  // With the exercise: after a swap, the same place asks for something else.
  const formKey = `${block.id} ${block.exerciseId}`;
  const form = typed[formKey] ?? setFormOf(prefill(block, done, { weightIsOptional }), exercise);
  const changeForm = (changed: SetForm) => {
    setErrors({});
    setTyped({ ...typed, [formKey]: changed });
  };

  const log = () => {
    const { values, errors: wrong } = readSetForm(form, exercise);
    if (!values) {
      setErrors(wrong);
      focusWrong();
      return;
    }
    // Puts the keyboard away; a tap on a button does not do that on every phone.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    const { warmUp } = form;
    const set = { id: crypto.randomUUID(), position: nextPosition(block), ...values, warmUp };
    saving.save({ ...set, blockId: block.id, exerciseId: block.exerciseId });
    const { [formKey]: _logged, ...others } = typed;
    setTyped(others);
    setExtraId(undefined);
    const { nameEn: name } = exercise;
    if (warmUp) return setAnnouncement(t('workout.warmUpLogged', { name }));
    const logged = t('workout.logged', { name, number: done + 1 });

    startRest(workout.id, block.restSeconds);
    const after: WorkoutBlockView = { ...block, sets: [...block.sets, { ...set, loggedAt: '' }] };
    // Someone who did a set more than asked chose this exercise, and goes on by themselves.
    const goesOn = next && isComplete(after) && !isComplete(block);
    if (goesOn) setChosenId(next.id);
    setAnnouncement(goesOn ? `${logged} ${t('workout.next', { name: nameOf(next.exerciseId) })}` : logged);
  };
  const doMain = () => {
    if (Date.now() - tappedAt.current < SETTLE_MS) return;
    tappedAt.current = Date.now();
    if (isEntering) log();
    else if (next) goTo(next.id);
    else askToFinish();
  };
  let main = form.warmUp ? t('set.logWarmUp') : t('set.log');
  if (!isEntering) main = next ? t('workout.next', { name: nameOf(next.exerciseId) }) : t('workout.finish');

  const floor = (
    <div className={styles.floor}>
      {rest?.workoutId === workout.id && <RestTimer rest={rest} onAdd={addRest} onStop={stopRest} />}
      {finish.isError && open === null && <ErrorNotice error={finish.error} />}
      <div className={isEntering ? styles.log : undefined}>
        {isEntering && <WarmUpToggle isOn={form.warmUp} onChange={(warmUp) => changeForm({ ...form, warmUp })} />}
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
        <button type="button" aria-label={t('exerciseMenu.open', { name: exercise.nameEn })} onClick={() => show('menu')}>
          <DotsIcon />
        </button>
      </div>
      <LoggedSets
        block={block}
        exercise={exercise}
        states={saving.states}
        isEntering={isEntering}
        onOpen={(set, name) => setOpen({ type: 'set', set, title: name })}
      />
      <div ref={content} className={styles.content}>
        {isEntering ? (
          <SetEntry block={block} exercise={exercise} form={form} errors={errors} onChange={changeForm} />
        ) : (
          <>
            <p className={styles.done}>
              {next ? t('workout.blockDone', { count: done, sets: block.target?.sets }) : t('workout.allDone')}
            </p>
            <Button onClick={() => setExtraId(block.id)}>{t('workout.addSet')}</Button>
          </>
        )}
        {/* Nothing says when an exercise without a target is done. */}
        {!block.target && done > 0 && next && (
          <Button onClick={() => goTo(next.id)}>{t('workout.next', { name: nameOf(next.exerciseId) })}</Button>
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
        {announcement}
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
            saving.drop(({ blockId }) => blockId === block.id);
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
      {open?.type === 'set' && (
        <SetSheet
          title={open.title}
          set={open.set}
          exercise={exercise}
          onClose={close}
          onSave={(values) => {
            const { id, position } = open.set;
            saving.save({ id, position, blockId: block.id, exerciseId: block.exerciseId, ...values });
            close();
          }}
          onDelete={() => {
            const { loggedAt: _loggedAt, ...set } = open.set;
            saving.remove({ ...set, blockId: block.id, exerciseId: block.exerciseId });
            close();
          }}
        />
      )}
    </Page>
  );
}
