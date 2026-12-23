import type { ExerciseSummary, WorkoutView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NetworkError } from '../../api';
import { Button } from '../../components/Button';
import { MoreIcon, ProblemIcon, UpIcon } from '../../components/icons';
import { formatSet } from '../../format';
import { errorText } from '../../i18n/errorText';
import { strayOf, type PendingSet, type Saving } from './pendingSets';
import styles from './UnsavedSets.module.css';

/** `62.5 kg × 8` never breaks into two lines. */
const together = (text: string) => text.replaceAll(' ', '\u00a0');

interface UnsavedSetsProps {
  workout: WorkoutView;
  exercises: Map<string, ExerciseSummary>;
  saving: Saving;
  /** Logs a set to its own exercise at another place in the workout. None once that is finished. */
  onLogElsewhere?: (pending: PendingSet) => void;
}

/** Every set that could not be saved, whichever exercise it is of, and what can be done about it. */
export function UnsavedSets({ workout, exercises, saving, onLogElsewhere }: UnsavedSetsProps) {
  const { t } = useTranslation();
  const [isListed, setIsListed] = useState(false);
  // One that is tried again stays, so that nothing jumps away under the finger.
  const shown = saving.pending.filter((one) => one.error !== undefined || strayOf(workout, one));
  if (shown.length === 0) return null;
  const isAlone = shown.length === 1;
  const inPlace = shown.filter((one) => !strayOf(workout, one));
  // More than one is a single line, or they would push the set in progress off the screen. Those
  // that need a decision are always there.
  const listed = isAlone || isListed ? shown : shown.filter((one) => strayOf(workout, one));

  const entry = (pending: PendingSet) => {
    const { set, deleted, state, error } = pending;
    const exercise = exercises.get(set.exerciseId);
    const name = exercise?.nameEn ?? t('editor.unknownExercise');
    const words = { name, done: exercise ? together(formatSet(set, exercise)) : '' };
    const isStray = strayOf(workout, pending);
    let text = isAlone ? t('unsaved.one', words) : t('unsaved.entry', words);
    if (deleted) text = isAlone ? t('unsaved.oneDeleted', words) : t('unsaved.entryDeleted', words);
    return (
      <li key={set.id} className={isStray ? styles.stray : styles.entry}>
        <div className={styles.text}>
          {isAlone && <ProblemIcon />}
          <p>
            {text}
            {isStray && <span>{t('unsaved.stray')}</span>}
            {!isStray && error !== undefined && !(error instanceof NetworkError) && <span>{errorText(t, error)}</span>}
          </p>
        </div>
        {isStray ? (
          <div className={styles.choice}>
            {onLogElsewhere && <Button onClick={() => onLogElsewhere(pending)}>{t('unsaved.logTo', { name })}</Button>}
            <Button onClick={() => saving.drop(({ id }) => id === set.id)}>{t('set.delete')}</Button>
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
    <section role="alert" className={styles.unsaved}>
      {!isAlone && (
        <div className={styles.entry}>
          <button type="button" className={styles.count} aria-expanded={isListed} onClick={() => setIsListed(!isListed)}>
            <ProblemIcon />
            {t('unsaved.count', { count: shown.length })}
            {isListed ? <UpIcon /> : <MoreIcon />}
          </button>
          {inPlace.length > 1 && (
            <Button busy={inPlace.every(({ state }) => state === 'saving')} onClick={saving.retryAll}>
              {t('unsaved.retryAll')}
            </Button>
          )}
        </div>
      )}
      {listed.length > 0 && <ul>{listed.map(entry)}</ul>}
    </section>
  );
}
