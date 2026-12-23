import { SET_LIMITS, type ExerciseSummary } from '@topgym/shared';
import i18n from '../../i18n';
import { gramsText, numberText, parseNumber } from '../../numbers';
import { takesWeight } from '../programs/blockForm';
import { parseWeight } from './parseWeight';
import type { SetValues } from './prefill';

/** What the fields of a set hold: text as it was typed, right or wrong. */
export interface SetForm {
  /** Reps, or seconds of a hold. */
  count: string;
  weight: string;
  warmUp: boolean;
}
export type SetErrors = Partial<Record<'count' | 'weight', string>>;

export const isHeld = ({ measure }: ExerciseSummary): boolean => measure === 'duration';

export function setFormOf(values: SetValues, exercise: ExerciseSummary, warmUp = false): SetForm {
  const count = isHeld(exercise) ? values.seconds : values.reps;
  return { count: count === null ? '' : numberText(count), weight: gramsText(values.weightG), warmUp };
}

/** Reads the fields: the numbers of a set as the API takes them, or what is wrong. */
export function readSetForm(
  form: SetForm,
  exercise: ExerciseSummary,
): { values: SetValues; errors?: undefined } | { values?: undefined; errors: SetErrors } {
  const { t } = i18n;
  const errors: SetErrors = {};
  const { min, max } = SET_LIMITS[isHeld(exercise) ? 'seconds' : 'reps'];
  const count = parseNumber(form.count);
  if (count === null || !Number.isInteger(count) || count < min || count > max) {
    errors.count = t('editor.wholeNumber', { min, max });
  }

  let weightG: number | null = null;
  if (takesWeight(exercise)) {
    weightG = parseWeight(form.weight);
    if (form.weight.trim()) {
      if (weightG === null) errors.weight = t('set.weightWrong', { max: SET_LIMITS.weightG.max / 1000 });
    } else if (exercise.measure === 'weight_reps') {
      errors.weight = exercise.weightIsAssistance ? t('set.helpMissing') : t('set.weightMissing');
    }
  }
  if (errors.count || errors.weight) return { errors };
  return { values: isHeld(exercise) ? { reps: null, seconds: count, weightG } : { reps: count, seconds: null, weightG } };
}
