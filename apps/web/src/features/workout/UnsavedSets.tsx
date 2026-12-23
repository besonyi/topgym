import type { ExerciseSummary, WorkoutView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, NetworkError } from '../../api';
import { Button } from '../../components/Button';
import { MoreIcon, ProblemIcon, UpIcon } from '../../components/icons';
import { formatSet } from '../../format';
import { errorText } from '../../i18n/errorText';
import { strayOf, type PendingSet } from './pendingSets';
import { isLostOnClosing, type Saving } from './personSets';
import styles from './UnsavedSets.module.css';
import { useLogElsewhere, type AddIfNeeded } from './useLogElsewhere';

/** `62.5 kg × 8` never breaks into two lines. */
const together = (text: string) => text.replaceAll(' ', '\u00a0');

/** Sending it again changes nothing. After a 401 or a 403 it can. */
const isRefused = (error: unknown) =>
  error instanceof ApiError && error.status >= 400 && error.status < 500 && ![401, 403].includes(error.status);

interface UnsavedSetsProps {
  /** As the API has it. None while it is not loaded. */
  workout?: Pick<WorkoutView, 'blocks'>;
  exercises: Map<string, ExerciseSummary>;
  saving: Saving;
  /** None once the workout is finished. */
  onAdd?: AddIfNeeded;
}

/** Every set that could not be saved, whichever exercise it is of, and what can be done about it. */
export function UnsavedSets({ workout, exercises, saving, onAdd }: UnsavedSetsProps) {
  const { t } = useTranslation();
  const [isListed, setIsListed] = useState(false);
  const { movingIds, logElsewhere } = useLogElsewhere(saving, onAdd);
  const isStray = (one: PendingSet) => workout !== undefined && strayOf(workout, one);
  const hasPlace = ({ set }: PendingSet) => workout?.blocks.some(({ exerciseId }) => exerciseId === set.exerciseId);
  // One that is tried again stays, so that nothing jumps away under the finger.
  const shown = saving.pending.filter((one) => one.error !== undefined || isStray(one));
  if (shown.length === 0) return null;
  const isAlone = shown.length === 1;
  const inPlace = shown.filter((one) => !isStray(one));
  // More than one is a single line, or they would push the set in progress off the screen. Those
  // that need a decision are always there.
  const listed = isAlone || isListed ? shown : shown.filter(isStray);

  /** A stray is nowhere in the workout. Of one that was refused, an earlier version can be on the server. */
  const giveUp = (one: PendingSet) =>
    isStray(one) ? saving.forget(({ id }) => id === one.set.id) : saving.remove(one.set);

  const entry = (pending: PendingSet) => {
    const { set, deleted, state, error } = pending;
    const exercise = exercises.get(set.exerciseId);
    const name = exercise?.nameEn ?? t('editor.unknownExercise');
    const words = { name, done: exercise ? together(formatSet(set, exercise)) : '' };
    const waits = isStray(pending);
    // In a workout in progress it can be opened among the others.
    const isStuck = !waits && !onAdd && !deleted && isRefused(error);
    const retry = (
      <Button busy={state === 'saving'} onClick={() => saving.retry(set.id)}>
        {t('unsaved.retry')}
      </Button>
    );
    let text = isAlone ? t('unsaved.one', words) : t('unsaved.entry', words);
    if (deleted) text = isAlone ? t('unsaved.oneDeleted', words) : t('unsaved.entryDeleted', words);
    return (
      <li key={set.id} className={waits || isStuck ? styles.stray : styles.entry}>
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
        {waits || isStuck ? (
          <div className={styles.choice}>
            {isStuck && retry}
            {waits && (onAdd || hasPlace(pending)) && (
              <Button busy={movingIds.has(set.id)} onClick={() => void logElsewhere(pending)}>
                {t('unsaved.logTo', { name })}
              </Button>
            )}
            <Button onClick={() => giveUp(pending)}>{t('set.delete')}</Button>
          </div>
        ) : (
          retry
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
      {isLostOnClosing(saving.pending) && <p className={styles.why}>{t('unsaved.closing')}</p>}
    </section>
  );
}
