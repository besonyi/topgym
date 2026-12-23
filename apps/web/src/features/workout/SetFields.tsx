import { SET_LIMITS, type ExerciseSummary } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { NumberField } from '../../components/NumberField';
import { takesWeight } from '../programs/blockForm';
import { weightTexts } from '../programs/weightTexts';
import { isHeld, type SetErrors, type SetForm } from './setForm';
import styles from './SetEntry.module.css';

interface SetFieldsProps {
  exercise: ExerciseSummary;
  /** The weight step of the target; without one, or with 0, the usual one of the exercise counts. */
  stepG?: number | null;
  form: SetForm;
  errors: SetErrors;
  onChange: (form: SetForm) => void;
  /** Says what the weight stands for; for someone who has not entered one yet. */
  explain?: boolean;
}

/** The weight and the reps or seconds of one set, large enough to read and hit between two sets. */
export function SetFields({ exercise, stepG, form, errors, onChange, explain }: SetFieldsProps) {
  const { t } = useTranslation();
  const { equipment, measure, weightIsAssistance } = exercise;
  const held = isHeld(exercise);

  let hint: string | undefined;
  if (weightIsAssistance) hint = t('set.help');
  else if (measure !== 'weight_reps' || !explain) hint = undefined;
  else if (equipment.includes('Dumbbell')) hint = t('set.dumbbell');
  else if (equipment.includes('Kettlebell')) hint = t('set.kettlebell');
  else if (equipment.includes('Barbell')) hint = t('set.barbell');

  return (
    <div className={styles.fields}>
      {takesWeight(exercise) && (
        <NumberField
          large
          decimal
          label={weightTexts(t, exercise).label}
          value={form.weight}
          min={SET_LIMITS.weightG.min}
          max={SET_LIMITS.weightG.max / 1000}
          step={(stepG || exercise.defaultStepG) / 1000}
          // Without added weight, an empty field is an answer.
          placeholder={measure === 'weight_reps' ? undefined : '0'}
          hint={hint}
          error={errors.weight}
          onChange={(weight) => onChange({ ...form, weight })}
        />
      )}
      <NumberField
        large
        label={held ? t('block.seconds') : t('block.reps')}
        value={form.count}
        {...SET_LIMITS[held ? 'seconds' : 'reps']}
        step={held ? 5 : 1}
        error={errors.count}
        onChange={(count) => onChange({ ...form, count })}
      />
    </div>
  );
}
