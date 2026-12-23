import { applyResult, type ExerciseFacts, type TargetState, type TargetValues } from '@topgym/shared';
import { formatWeight } from '../../format';
import i18n from '../../i18n';

/** What a hit makes of a target, asked of the rules themselves. */
function afterHit(state: TargetState, facts: ExerciseFacts): TargetValues {
  const { values } = state;
  const set = {
    reps: values.kind === 'reps' ? values.repsHigh : null,
    seconds: values.kind === 'hold' ? values.seconds : null,
    weightG: values.weightG,
    warmUp: false,
  };
  return applyResult(state, Array.from({ length: values.sets }, () => set), facts).next.values;
}

const range = (low: number, high: number) => (low === high ? String(low) : `${low}–${high}`);

/** One line on how a target gets harder, with its own numbers. */
export function ruleText(target: Omit<TargetState, 'missCount'>, facts: ExerciseFacts): string {
  const { t } = i18n;
  const { sets, weightG } = target.values;
  // Not chosen yet: any weight that a step fits into gives the same text.
  const now = { ...target.values, weightG: weightG ?? (facts.measure === 'weight_reps' ? target.stepG : 0) };
  const next = afterHit({ ...target, values: now, missCount: 0 }, facts);

  if (now.kind === 'hold' || next.kind === 'hold') {
    const seconds = (values: TargetValues) =>
      t('units.seconds', { value: values.kind === 'hold' ? values.seconds : 0 });
    return t('rules.moreSeconds', {
      goal: t('rules.hold', { seconds: seconds(now), count: sets }),
      seconds: seconds(next),
    });
  }

  const goal = t('rules.goal', { reps: t('units.reps', { count: now.repsHigh }), count: sets });
  const change = (next.weightG ?? 0) - now.weightG;
  if (change === 0) return t('rules.moreReps', { goal, range: range(next.repsLow, next.repsHigh) });
  const values = { goal, weight: formatWeight(Math.abs(change)), reps: t('units.reps', { count: now.repsLow }) };
  const again = now.repsLow < now.repsHigh;
  if (change > 0) return again ? t('rules.moreWeightAgain', values) : t('rules.moreWeight', values);
  return again ? t('rules.lessHelpAgain', values) : t('rules.lessHelp', values);
}
