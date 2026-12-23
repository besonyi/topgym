import { useQuery } from '@tanstack/react-query';
import type { ExerciseSummary } from '@topgym/shared';
import { queries } from '../../api';

const byId = (exercises: ExerciseSummary[]) => new Map(exercises.map((exercise) => [exercise.id, exercise]));

/** For screens that show what an id stands for. */
export const useExercisesById = () => useQuery({ ...queries.exercises, select: byId });
