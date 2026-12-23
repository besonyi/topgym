import {
  PROGRAM_LIMITS,
  TARGET_LIMITS,
  type ExerciseSummary,
  type SetRule,
  type TargetNumber,
  type TargetValues,
} from '@topgym/shared';
import i18n from '../../i18n';
import { gramsText, numberText, parseGrams, parseNumber } from '../../numbers';
import type { DraftBlock } from './draft';

/** What the fields of a block hold: text as it was typed, right or wrong. */
export interface BlockForm {
  rule: SetRule;
  /** Progress without weight: a step of 0. */
  repsOnly: boolean;
  sets: string;
  /** The only number of reps when the rule adds weight every time. */
  low: string;
  high: string;
  seconds: string;
  rest: string;
  weight: string;
  step: string;
}

type Field = Exclude<keyof BlockForm, 'rule' | 'repsOnly'>;
export type BlockErrors = Partial<Record<Field, string>>;

export const takesWeight = ({ measure, takesAddedWeight }: ExerciseSummary): boolean =>
  measure === 'weight_reps' || takesAddedWeight;

/** Whether a hit can make the target heavier, so that there is a rule and a step to choose. */
export const canGetHeavier = (exercise: ExerciseSummary): boolean =>
  exercise.measure !== 'duration' && takesWeight(exercise);

export function formOf({ rule, stepG, restSeconds, values }: DraftBlock, exercise: ExerciseSummary): BlockForm {
  const isHold = values.kind === 'hold';
  return {
    rule,
    repsOnly: canGetHeavier(exercise) && stepG === 0,
    sets: numberText(values.sets),
    low: isHold ? '' : numberText(values.repsLow),
    high: isHold ? '' : numberText(values.repsHigh),
    seconds: isHold ? numberText(values.seconds) : '',
    rest: numberText(restSeconds),
    weight: gramsText(values.weightG),
    step: gramsText(stepG || exercise.defaultStepG),
  };
}

/**
 * Reads the fields: a changed `block`, or what is wrong. The limits are those of the API, which
 * takes a number past them only where the rules had taken a target to it: `known` are the targets
 * of this exercise in the saved program.
 */
export function readForm(
  form: BlockForm,
  block: DraftBlock,
  exercise: ExerciseSummary,
  known: TargetValues[] = [],
): { block: DraftBlock; errors?: undefined } | { block?: undefined; errors: BlockErrors } {
  const { t } = i18n;
  const errors: BlockErrors = {};
  const isKnown = (name: TargetNumber, value: number | null) =>
    known.some((values: Partial<Record<TargetNumber, number | null>>) => values[name] === value);

  const whole = (field: Field, { min, max }: { min: number; max: number }, name?: TargetNumber): number => {
    const value = parseNumber(form[field]);
    if (value !== null && Number.isInteger(value) && ((value >= min && value <= max) || (name && isKnown(name, value)))) {
      return value;
    }
    errors[field] = t('editor.wholeNumber', { min, max });
    return NaN;
  };
  const target = (field: Field, name: TargetNumber) => whole(field, TARGET_LIMITS[name], name);

  const sets = target('sets', 'sets');
  let weightG: number | null = null;
  if (takesWeight(exercise) && form.weight.trim()) {
    const { max } = TARGET_LIMITS.weightG;
    weightG = parseGrams(form.weight);
    if (weightG === null || (weightG > max && !isKnown('weightG', weightG))) {
      errors.weight = t('block.weightWrong', { max: max / 1000 });
    }
  }

  let values: TargetValues;
  if (block.values.kind === 'hold') {
    values = { kind: 'hold', sets, seconds: target('seconds', 'seconds'), weightG };
  } else {
    const repsLow = target('low', 'repsLow');
    const repsHigh = form.rule === 'weight_every_time' ? repsLow : target('high', 'repsHigh');
    if (repsHigh < repsLow) errors.high = t('block.highBelowLow');
    values = { kind: 'reps', sets, repsLow, repsHigh, weightG };
  }

  let { stepG } = block;
  if (canGetHeavier(exercise)) {
    stepG = form.repsOnly ? 0 : (parseGrams(form.step) ?? 0);
    const { max } = PROGRAM_LIMITS.stepG;
    if (!form.repsOnly && (stepG <= 0 || stepG > max)) {
      errors.step = t('block.stepWrong', { max: max / 1000 });
    }
  }

  const restSeconds = whole('rest', PROGRAM_LIMITS.restSeconds);
  if (Object.keys(errors).length > 0) return { errors };
  return { block: { ...block, rule: form.rule, stepG, restSeconds, values } };
}
