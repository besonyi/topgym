/** How the sets of an exercise are logged and judged. */
export const MEASURES = ['weight_reps', 'bodyweight_reps', 'duration', 'distance_time'] as const;
export type Measure = (typeof MEASURES)[number];

export interface ExerciseFacts {
  measure: Measure;
  /** On bodyweight_reps, a hit then adds a weight step instead of a rep, unless the step is 0. */
  takesAddedWeight: boolean;
  weightIsAssistance: boolean;
}

/** One exercise of the fixed list, as `GET /api/exercises` gives it. */
export interface ExerciseSummary extends ExerciseFacts {
  /** MoveKit's slug. */
  id: string;
  nameEn: string;
  nameRo: string | null;
  aliases: string[];
  primaryMuscles: string[];
  secondaryMuscles: string[];
  equipment: string[];
  defaultStepG: number;
}

export interface ExerciseList {
  exercises: ExerciseSummary[];
}

/** The weight step, in grams, for an exercise that uses this equipment. */
export function defaultStepG(equipment: string[]): number {
  return equipment.some((item) => /dumbbell|kettlebell/i.test(item)) ? 1000 : 2500;
}
