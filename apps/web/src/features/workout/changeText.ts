import {
  MISSES_BEFORE_DROP,
  type ExerciseSummary,
  type FinishSummary,
  type TargetChange,
  type TargetValues,
} from '@topgym/shared';
import { formatTarget, formatWeight } from '../../format';
import i18n from '../../i18n';

interface Sentence {
  text: string;
  /** A target that was met in full. */
  isHit: boolean;
}

export interface ChangeTexts {
  /** In the order of the workout. */
  sentences: Sentence[];
  /** The names of the exercises whose target stayed as it was, or that have none of their own. */
  unchanged: string[];
}

/** What a workout did to its targets, in words. */
export function describeChanges(
  { workout, changes }: FinishSummary,
  exercises: Map<string, ExerciseSummary>,
): ChangeTexts {
  const texts: ChangeTexts = { sentences: [], unchanged: [] };
  for (const change of changes) {
    const exercise = exercises.get(change.exerciseId);
    // Without the exercise there is no telling what its numbers mean.
    if (!exercise) continue;
    const isOnly = changes.filter(({ exerciseId }) => exerciseId === exercise.id).length === 1;
    const name = isOnly
      ? exercise.nameEn
      : i18n.t('summary.sameExercise', { name: exercise.nameEn, work: formatTarget(change.before, exercise).work });
    const text = sentenceOf(change, exercise, name);
    if (text) texts.sentences.push({ text, isHit: change.outcome === 'hit' });
    else texts.unchanged.push(name);
  }
  // Swapped and added exercises have no target here. A one-off workout has none at all.
  if (workout.name) {
    const told = new Set(changes.map(({ exerciseId }) => exerciseId));
    const others = new Set(workout.blocks.map(({ exerciseId }) => exerciseId).filter((id) => !told.has(id)));
    texts.unchanged.push(...[...others].flatMap((id) => exercises.get(id)?.nameEn ?? []));
  }
  return texts;
}

/**
 * One sentence, or null if there is nothing to tell. All in the past tense, whose verbs are the
 * same for "Bench Press" and "Pull Ups", and which stays true in a workout of long ago.
 */
function sentenceOf(change: TargetChange, exercise: ExerciseSummary, name: string): string | null {
  const { t } = i18n;
  const { before, after, outcome, dropped } = change;
  const { hasNewWeight, hasNewWork } = compare(before, after);
  const goal = goalOf(change, exercise);
  const isHelpOnly = exercise.weightIsAssistance && hasNewWeight && !hasNewWork;

  if (dropped) {
    const values = { name, goal, misses: t('summary.misses', { count: MISSES_BEFORE_DROP }) };
    return isHelpOnly ? t('summary.moreHelp', values) : t('summary.dropped', values);
  }
  const isFirstWeight = exercise.measure === 'weight_reps' && before.weightG === null && after.weightG !== null;
  if (outcome === 'miss') {
    const values = { name, goal, misses: t('summary.misses', { count: change.misses }) };
    return isFirstWeight ? t('summary.startedMiss', values) : t('summary.stayed', values);
  }
  if (!hasNewWeight && !hasNewWork) return null;
  if (isFirstWeight) return t('summary.started', { name, goal });
  return isHelpOnly ? t('summary.lessHelp', { name, goal }) : t('summary.up', { name, goal });
}

function compare(before: TargetValues, after: TargetValues) {
  const workOf = (values: TargetValues) =>
    values.kind === 'hold' ? [values.seconds] : [values.repsLow, values.repsHigh];
  return {
    hasNewWeight: before.weightG !== after.weightG,
    hasNewWork: workOf(before).join() !== workOf(after).join(),
  };
}

/** The part of the target that changed or, where nothing did, the part that gets harder with a hit. */
function goalOf({ before, after }: TargetChange, exercise: ExerciseSummary): string {
  const { t } = i18n;
  const work =
    after.kind === 'hold' ? t('units.seconds', { value: after.seconds }) : formatTarget(after, exercise).work;
  const { hasNewWeight, hasNewWork } = compare(before, after);
  if (hasNewWeight && hasNewWork) return t('summary.both', { work, weight: weightOf(after, exercise) });
  if (hasNewWeight) return weightOf(after, exercise);
  if (hasNewWork || after.kind === 'hold') return work;
  // Without help or added weight there is only the work to go by; a barbell has 0 kg, too.
  const isWorkOnly = !after.weightG && (exercise.measure !== 'weight_reps' || exercise.weightIsAssistance);
  return isWorkOnly ? work : weightOf(after, exercise);
}

function weightOf(values: TargetValues, exercise: ExerciseSummary): string {
  const { t } = i18n;
  if (exercise.weightIsAssistance) return t('summary.help', { weight: formatWeight(values.weightG ?? 0) });
  return formatTarget(values, exercise).weight ?? t('summary.noAddedWeight');
}
