import type { ExerciseSummary, WorkoutView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NetworkError } from '../../api';
import { Button } from '../../components/Button';
import { MoreIcon, ProblemIcon, UpIcon } from '../../components/icons';
import { formatSet } from '../../format';
import { errorText } from '../../i18n/errorText';
import { strayOf, withPending, type PendingSet } from './pendingSets';
import type { Saving } from './personSets';
import { nextPosition } from './progress';
import styles from './UnsavedSets.module.css';

/** `62.5 kg × 8` never breaks into two lines. */
const together = (text: string) => text.replaceAll(' ', '\u00a0');

interface UnsavedSetsProps {
  /** As the API has it. None while it is not loaded. */
  workout?: Pick<WorkoutView, 'blocks'>;
  exercises: Map<string, ExerciseSummary>;
  saving: Saving;
  /** Adds an exercise and gives the id of its block. None once the workout is finished. */
  onAdd?: (exerciseId: string) => Promise<string | undefined>;
}

/** Every set that could not be saved, whichever exercise it is of, and what can be done about it. */
export function UnsavedSets({ workout, exercises, saving, onAdd }: UnsavedSetsProps) {
  const { t } = useTranslation();
  const [isListed, setIsListed] = useState(false);
  /** The set that is being logged to its exercise at another place. */
  const [movingId, setMovingId] = useState<string>();
  const isStray = (one: PendingSet) => workout !== undefined && strayOf(workout, one);
  const placeOf = (one: PendingSet) => {
    const blocks = workout ? withPending(workout, saving.pending).blocks : [];
    return blocks.find(({ exerciseId }) => exerciseId === one.set.exerciseId);
  };
  const logElsewhere = async (one: PendingSet) => {
    const other = placeOf(one);
    setMovingId(one.set.id);
    const blockId = other?.id ?? (await onAdd?.(one.set.exerciseId));
    setMovingId(undefined);
    if (blockId) saving.save({ ...one.set, blockId, position: other ? nextPosition(other) : 0 });
  };
  // One that is tried again stays, so that nothing jumps away under the finger.
  const shown = saving.pending.filter((one) => one.error !== undefined || isStray(one));
  if (shown.length === 0) return null;
  const isAlone = shown.length === 1;
  const inPlace = shown.filter((one) => !isStray(one));
  // More than one is a single line, or they would push the set in progress off the screen. Those
  // that need a decision are always there.
  const listed = isAlone || isListed ? shown : shown.filter(isStray);

  const entry = (pending: PendingSet) => {
    const { set, deleted, state, error } = pending;
    const exercise = exercises.get(set.exerciseId);
    const name = exercise?.nameEn ?? t('editor.unknownExercise');
    const words = { name, done: exercise ? together(formatSet(set, exercise)) : '' };
    const waits = isStray(pending);
    let text = isAlone ? t('unsaved.one', words) : t('unsaved.entry', words);
    if (deleted) text = isAlone ? t('unsaved.oneDeleted', words) : t('unsaved.entryDeleted', words);
    return (
      <li key={set.id} className={waits ? styles.stray : styles.entry}>
        <div className={styles.text}>
          {isAlone && <ProblemIcon />}
          <div>
            <p role={isAlone ? 'alert' : undefined}>{text}</p>
            {waits && <p className={styles.why}>{t('unsaved.stray')}</p>}
            {!waits && error !== undefined && !(error instanceof NetworkError) && (
              <p className={styles.why}>{errorText(t, error)}</p>
            )}
          </div>
        </div>
        {waits ? (
          <div className={styles.choice}>
            {(onAdd || placeOf(pending)) && (
              <Button busy={movingId === set.id} onClick={() => void logElsewhere(pending)}>
                {t('unsaved.logTo', { name })}
              </Button>
            )}
            <Button onClick={() => saving.forget(({ id }) => id === set.id)}>{t('set.delete')}</Button>
          </div>
        ) : (
          <Button busy={state === 'saving'} onClick={() => saving.retry(set.id)}>
            {t('unsaved.retry')}
          </Button>
        )}
      </li>
    );
  };

  return (
    <section className={styles.unsaved}>
      {!isAlone && (
        <div className={styles.entry}>
          <div className={styles.count}>
            <ProblemIcon />
            <p role="alert">{t('unsaved.count', { count: shown.length })}</p>
            <button
              type="button"
              aria-label={t('unsaved.each')}
              aria-expanded={isListed}
              onClick={() => setIsListed(!isListed)}
            >
              {isListed ? <UpIcon /> : <MoreIcon />}
            </button>
          </div>
          {inPlace.length > 1 && (
            <Button busy={inPlace.every(({ state }) => state === 'saving')} onClick={saving.retryAll}>
              {t('unsaved.retryAll')}
            </Button>
          )}
        </div>
      )}
      {listed.length > 0 && <ul>{listed.map(entry)}</ul>}
      <p className={styles.why}>{t('unsaved.closing')}</p>
    </section>
  );
}
