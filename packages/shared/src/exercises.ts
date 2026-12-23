export type Measure = 'weight_reps' | 'bodyweight_reps' | 'duration' | 'distance_time';

export interface ExerciseFacts {
  measure: Measure;
  takesAddedWeight: boolean;
  weightIsAssistance: boolean;
}

/** The weight step, in grams, for an exercise that uses this equipment. */
export function defaultStepG(equipment: string[]): number {
  return equipment.some((item) => /dumbbell|kettlebell/i.test(item)) ? 1000 : 2500;
}
