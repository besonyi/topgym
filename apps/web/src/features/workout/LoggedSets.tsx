import type { ExerciseSummary, SetView, WorkoutBlockView } from '@topgym/shared';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { LoggedSet, setNames } from './LoggedSet';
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
  const names = setNames(t, block.sets);
  const list = useRef<HTMLUListElement>(null);
  // The place of the next set stays in sight, with those before it one swipe away.
  useEffect(() => {
    const now = list.current!.querySelector<HTMLElement>('[data-now]');
    list.current!.scrollLeft = now ? now.offsetLeft - list.current!.clientWidth / 2 : list.current!.scrollWidth;
  }, [block.id, block.sets.length, isEntering]);
  return (
    <ul ref={list} className={styles.sets} aria-label={t('set.logged')}>
      {block.sets.map((set, at) => (
        <LoggedSet
          key={set.id}
          set={set}
          name={names[at]}
          exercise={exercise}
          state={states[set.id]}
          onOpen={() => onOpen(set, names[at])}
        />
      ))}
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
