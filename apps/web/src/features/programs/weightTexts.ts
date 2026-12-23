import type { ExerciseSummary } from '@topgym/shared';
import type { TFunction } from 'i18next';

/** What the weight of an exercise means, and what an empty field does. */
export function weightTexts(t: TFunction, exercise: ExerciseSummary): { label: string; hint: string } {
  const { measure, weightIsAssistance, equipment } = exercise;
  if (weightIsAssistance) return { label: t('block.help'), hint: t('block.weightHelp') };
  if (measure !== 'weight_reps') return { label: t('block.addedWeight'), hint: t('block.weightNone') };
  const label = t('block.weight');
  if (equipment.includes('Dumbbell')) return { label, hint: t('block.weightDumbbell') };
  if (equipment.includes('Kettlebell')) return { label, hint: t('block.weightKettlebell') };
  return { label, hint: equipment.includes('Barbell') ? t('block.weightTotal') : t('block.weightFirst') };
}
