import type { ExerciseSummary, FinishSummary, TargetChange, TargetValues } from '@topgym/shared';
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
    const name = nameOf(change, changes.filter(({ exerciseId }) => exerciseId === exercise.id), exercise);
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

/** The name of the exercise. If it has several targets, with as much of this one as tells it from the others. */
function nameOf(change: TargetChange, same: TargetChange[], exercise: ExerciseSummary): string {
  const { t } = i18n;
  if (same.length === 1) return exercise.nameEn;
  const describe = ({ before, rule }: TargetChange) => {
    const { work, weight } = formatTarget(before, exercise);
    const everyTime = rule === 'weight_every_time' && t('summary.everyTime');
    return [[work], [work, everyTime], [work, weight], [work, weight, everyTime]].map((parts) =>
      parts.filter(Boolean).join(', '),
    );
  };
  const all = same.map(describe);
  // If nothing tells them apart it is -1, which takes the longest.
  const enough = all[0].findIndex((_, at) => new Set(all.map((texts) => texts[at])).size === all.length);
  return t('summary.sameExercise', { name: exercise.nameEn, target: describe(change).at(enough) });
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
  const misses = t('summary.misses', { count: change.misses });

  if (dropped) {
    const values = { name, goal, misses };
    return isHelpOnly ? t('summary.moreHelp', values) : t('summary.dropped', values);
  }
  const isFirstWeight = exercise.measure === 'weight_reps' && before.weightG === null && after.weightG !== null;
  if (outcome === 'miss') {
    const values = { name, goal, misses };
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
  const both = () => t('summary.both', { work, weight: weightOf(after, exercise) });
  if (hasNewWeight && hasNewWork) return both();
  if (hasNewWeight) return weightOf(after, exercise);
  if (hasNewWork) return work;
  if (after.kind === 'hold') return after.weightG ? both() : work;
  // Without help or added weight there is only the work to go by; a barbell has 0 kg, too.
  const isWorkOnly = !after.weightG && (exercise.measure !== 'weight_reps' || exercise.weightIsAssistance);
  return isWorkOnly ? work : weightOf(after, exercise);
}

function weightOf(values: TargetValues, exercise: ExerciseSummary): string {
  const { t } = i18n;
  if (exercise.weightIsAssistance) return t('summary.help', { weight: formatWeight(values.weightG ?? 0) });
  return formatTarget(values, exercise).weight ?? t('summary.noAddedWeight');
}
