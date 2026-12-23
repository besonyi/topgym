import type { ExerciseSummary, SetView } from '@topgym/shared';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { formatSet } from '../../format';
import styles from './LoggedSets.module.css';
import type { SetStates } from './pendingSets';

/** What each set of a block is called: `Set 2`, or `Warm-up`, which has no number. */
export function setNames(t: TFunction, sets: SetView[]): string[] {
  let number = 0;
  return sets.map(({ warmUp }) => (warmUp ? t('set.warmUp') : t('set.number', { number: ++number })));
}

interface LoggedSetProps {
  set: SetView;
  name: string;
  exercise: ExerciseSummary;
  state?: SetStates[string];
  onOpen: () => void;
}

/** One set that was done, to tap and correct. */
export function LoggedSet({ set, name, exercise, state, onOpen }: LoggedSetProps) {
  const { t } = useTranslation();
  const note = state === 'failed' ? t('set.notSaved') : state === 'saving' ? t('set.saving') : undefined;
  const change = t('set.change', { name, done: formatSet(set, exercise) });
  return (
    <li>
      <button
        type="button"
        className={`${styles.set} ${styles.done} ${set.warmUp ? styles.warmUp : ''}`}
        aria-label={note ? `${change}. ${note}` : change}
        onClick={onOpen}
      >
        <span className={`${styles.name} ${state === 'failed' ? styles.failed : ''}`}>
          {state === 'failed' ? note : name}
        </span>
        <span className="figure">{formatSet(set, exercise, { short: true })}</span>
      </button>
    </li>
  );
}
