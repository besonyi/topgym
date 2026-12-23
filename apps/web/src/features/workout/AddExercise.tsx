import type { ExerciseSummary } from '@topgym/shared';
import { ErrorNotice } from '../../components/Notice';
import { ExercisePicker } from '../exercises/ExercisePicker';
import styles from './AddExercise.module.css';
import type { BlockChanges } from './useBlockChanges';

interface AddExerciseProps {
  changes: BlockChanges;
  onPick: (exercise: ExerciseSummary) => void;
}

/** The exercises to choose from; choosing one adds it to the workout. */
export function AddExercise({ changes: { isPending, error }, onPick }: AddExerciseProps) {
  return (
    <>
      {error !== null && (
        <div className={styles.problem}>
          <ErrorNotice error={error} texts={{ validation: 'workout.tooMany' }} />
        </div>
      )}
      <div className={styles.picker} aria-busy={isPending} inert={isPending}>
        <ExercisePicker onPick={onPick} />
      </div>
    </>
  );
}
