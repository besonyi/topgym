import type { ExerciseSummary, SetView, WorkoutBlockView } from '@topgym/shared';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { formatSet } from '../../format';
import styles from './LoggedSets.module.css';
import type { SetStates } from './pendingSets';
import { workingSets } from './progress';

interface LoggedSetsProps {
  block: WorkoutBlockView;
  exercise: ExerciseSummary;
  states: SetStates;
  /** Whether the next set is being entered; its place is then lit. */
  isEntering: boolean;
  onOpen: (set: SetView, name: string) => void;
}

/** The sets of one exercise in a row: what was done, to tap and correct, and the places still empty. */
export function LoggedSets({ block, exercise, states, isEntering, onOpen }: LoggedSetsProps) {
  const { t } = useTranslation();
  const done = workingSets(block).length;
  const empty = Math.max((block.target?.sets ?? 0) - done, isEntering ? 1 : 0);
  let number = 0;
  const list = useRef<HTMLUListElement>(null);
  // The place of the next set stays in sight, with those before it one swipe away.
  useEffect(() => {
    const now = list.current!.querySelector<HTMLElement>('[data-now]');
    list.current!.scrollLeft = now ? now.offsetLeft - list.current!.clientWidth / 2 : list.current!.scrollWidth;
  }, [block.id, block.sets.length, isEntering]);
  return (
    <ul ref={list} className={styles.sets} aria-label={t('set.logged')}>
      {block.sets.map((set) => {
        const name = set.warmUp ? t('set.warmUp') : t('set.number', { number: ++number });
        const state = states[set.id];
        const note = state === 'failed' ? t('set.notSaved') : state === 'saving' ? t('set.saving') : undefined;
        const change = t('set.change', { name, done: formatSet(set, exercise) });
        return (
          <li key={set.id}>
            <button
              type="button"
              className={`${styles.set} ${styles.done} ${set.warmUp ? styles.warmUp : ''}`}
              aria-label={note ? `${change}. ${note}` : change}
              onClick={() => onOpen(set, name)}
            >
              <span className={`${styles.name} ${state === 'failed' ? styles.failed : ''}`}>
                {state === 'failed' ? note : name}
              </span>
              <span className="figure">{formatSet(set, exercise, { short: true })}</span>
            </button>
          </li>
        );
      })}
      {Array.from({ length: empty }, (_, at) => (
        // What they say is above already: which set it is, of how many.
        <li
          key={at}
          aria-hidden="true"
          data-now={(at === 0 && isEntering) || undefined}
          className={`${styles.set} ${at === 0 && isEntering ? styles.now : ''}`}
        >
          <span className={styles.name}>{t('set.number', { number: done + at + 1 })}</span>
        </li>
      ))}
    </ul>
  );
}
