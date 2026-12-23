import { useQuery } from '@tanstack/react-query';
import type { ExerciseSummary } from '@topgym/shared';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { queries } from '../../api';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Rows } from '../../components/Row';
import { SelectField } from '../../components/SelectField';
import styles from './ExerciseSearch.module.css';
import { isOffered, searchExercises, type ExerciseFilter } from './search';

/** How many are drawn at once, and added when the end comes near. */
const STEP = 40;
const ALL: ExerciseFilter = { text: '', muscle: null, equipment: null };

/** What is searched for, and how much of the result is drawn. */
export interface Search {
  filter: ExerciseFilter;
  limit: number;
}
export const START: Search = { filter: ALL, limit: STEP };

export interface SearchProps {
  search: Search;
  onSearch: (search: Search) => void;
}

interface ExerciseSearchProps extends SearchProps {
  /** Leaves out what it returns false for. Give the same function each time. */
  only?: (exercise: ExerciseSummary) => boolean;
  /** One entry of the list, with the exercise's id as its key. */
  row: (exercise: ExerciseSummary) => ReactNode;
}

/** The exercises, to search and to filter. */
export function ExerciseSearch({ search, onSearch, only = isOffered, row }: ExerciseSearchProps) {
  const { t } = useTranslation();
  const { data, error, isFetching, refetch } = useQuery(queries.exercises);
  const { filter, limit } = search;

  const list = useMemo(() => data?.filter((exercise) => isOffered(exercise) && only(exercise)) ?? [], [data, only]);
  const found = useMemo(() => searchExercises(list, filter), [list, filter]);
  const choices = useMemo(() => {
    const sorted = (names: string[]) => [...new Set(names)].sort();
    return {
      muscles: sorted(list.flatMap(({ primaryMuscles }) => primaryMuscles)),
      equipment: sorted(list.flatMap(({ equipment }) => equipment)),
    };
  }, [list]);

  if (!data) {
    return error ? <ErrorNotice error={error} onRetry={() => void refetch()} retrying={isFetching} /> : <Loading />;
  }

  const change = (more: Partial<ExerciseFilter>) => onSearch({ filter: { ...filter, ...more }, limit: STEP });
  return (
    <div className={styles.search}>
      <Field
        label={t('exercises.search')}
        type="search"
        autoComplete="off"
        enterKeyHint="search"
        value={filter.text}
        onChange={(event) => change({ text: event.target.value })}
        // The results are there already; the key only puts the keyboard away.
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      />
      <div className={styles.filters}>
        <SelectField
          label={t('exercises.muscle')}
          none={t('exercises.anyMuscle')}
          options={choices.muscles}
          value={filter.muscle}
          onChange={(muscle) => change({ muscle })}
        />
        <SelectField
          label={t('exercises.equipment')}
          none={t('exercises.anyEquipment')}
          options={choices.equipment}
          value={filter.equipment}
          onChange={(equipment) => change({ equipment })}
        />
      </div>
      <p role="status" className={styles.count}>
        {found.length > 0 ? t('exercises.count', { count: found.length }) : t('exercises.none')}
      </p>
      {found.length === 0 && <Button onClick={() => change(ALL)}>{t('exercises.clear')}</Button>}
      {found.length > 0 && (
        <div className={styles.results}>
          <Rows>{found.slice(0, limit).map(row)}</Rows>
          {limit < found.length && <More key={limit} onMore={() => onSearch({ filter, limit: limit + STEP })} />}
        </div>
      )}
    </div>
  );
}

/** Asks for more when the end of the list comes near, or when it is tapped. */
function More({ onMore }: { onMore: () => void }) {
  const { t } = useTranslation();
  const near = useRef<HTMLSpanElement>(null);
  const more = useRef(onMore);
  useEffect(() => {
    more.current = onMore;
  });
  useEffect(() => {
    const observer = new IntersectionObserver(([{ isIntersecting }]) => isIntersecting && more.current());
    observer.observe(near.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <span ref={near} className={styles.near} />
      <Button onClick={onMore}>{t('exercises.more')}</Button>
    </>
  );
}

/** What tells exercises with similar names apart. */
export const exerciseDetail = ({ primaryMuscles, equipment }: ExerciseSummary): string =>
  [primaryMuscles.join(', '), equipment.join(', ')].filter(Boolean).join(' · ');
