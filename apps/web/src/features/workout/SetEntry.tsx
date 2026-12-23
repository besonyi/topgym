import type { ExerciseSummary, WorkoutBlockView } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { formatGoal, formatSet } from '../../format';
import { workingSets } from './progress';
import styles from './SetEntry.module.css';
import { SetFields } from './SetFields';
import type { SetErrors, SetForm } from './setForm';

interface SetEntryProps {
  block: WorkoutBlockView;
  exercise: ExerciseSummary;
  form: SetForm;
  errors: SetErrors;
  onChange: (form: SetForm) => void;
}

/** The set in progress: which one, what it should be, what it was last time, and what it is now. */
export function SetEntry({ block, exercise, form, errors, onChange }: SetEntryProps) {
  const { t } = useTranslation();
  const { target, lastSets, sets } = block;
  const done = workingSets(block).length;
  const last = lastSets[done];
  const number = done + 1;
  const isPlanned = target !== null && number <= target.sets;
  // Nothing to go by yet, so say what the weight stands for.
  const isFirst = (target?.weightG ?? null) === null && sets.length === 0 && lastSets.length === 0;
  return (
    <>
      <div className={styles.goal}>
        <p className={styles.number}>
          {isPlanned ? t('set.numberOf', { number, sets: target.sets }) : t('set.number', { number })}
        </p>
        <dl>
          {target && (
            <div>
              <dt>{t('set.target')}</dt>
              <dd className="figure">{formatGoal(target, exercise)}</dd>
            </div>
          )}
          {last && (
            <div>
              <dt>{t('set.last')}</dt>
              <dd className="figure">{formatSet(last, exercise)}</dd>
            </div>
          )}
        </dl>
      </div>
      <SetFields
        exercise={exercise}
        stepG={block.stepG}
        form={form}
        errors={errors}
        onChange={onChange}
        explain={isFirst}
      />
    </>
  );
}
