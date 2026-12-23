import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ExerciseSummary, SetInput, SetView, WorkoutBlockView, WorkoutView } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { api, queryKeys } from '../../api';
import { ErrorNotice } from '../../components/Notice';
import { usePendingSets } from '../workout/personSets';
import { SetSheet } from '../workout/SetSheet';
import { storeWorkout } from '../workout/storeWorkout';

export interface Correction {
  workoutId: string;
  block: WorkoutBlockView;
  exercise: ExerciseSummary;
  /** `Set 2`, or `Warm-up`. */
  title: string;
  set: Omit<SetView, 'loggedAt'>;
  /** It is being added. Its id is made before, so that sending it again cannot add it twice. */
  isNew: boolean;
}

type Change = { type: 'save'; values: Omit<SetView, 'id' | 'position' | 'loggedAt'> } | { type: 'delete' };

/** Corrects, adds or deletes a set of a finished workout. It stays open until that is done. */
export function CorrectionSheet({ workoutId, block, exercise, title, set, isNew, onClose }: Correction & { onClose: () => void }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const saving = usePendingSets(workoutId);
  const path = `/api/workouts/${workoutId}/sets/${set.id}`;
  const correct = useMutation({
    mutationFn: (change: Change) =>
      // After what is still on its way for this workout from before it was finished.
      saving.run(() => {
        // An older version of this set that could not be saved must not come after this one, not even
        // when the answer to this one is lost.
        saving.forget(({ id }) => id === set.id);
        if (change.type === 'delete') return api<WorkoutView>('DELETE', path);
        const { reps, seconds, weightG, warmUp } = change.values;
        const input: SetInput = {
          blockId: block.id,
          exerciseId: block.exerciseId,
          position: set.position,
          reps,
          seconds,
          weightG,
          warmUp,
        };
        return api<WorkoutView>('PUT', path, input);
      }),
    onSuccess: (workout) => {
      // Loads again whatever a correction can change: histories, targets, summaries, last time's sets.
      storeWorkout(client, workout);
      onClose();
    },
    onError: () => {
      // It may have been saved all the same, and only the answer is missing.
      void client.invalidateQueries({ queryKey: queryKeys.workouts });
      void client.invalidateQueries({ queryKey: queryKeys.programs });
    },
  });
  return (
    <SetSheet
      // The exercise can be out of sight behind the sheet.
      title={t('history.setOf', { exercise: exercise.nameEn, set: title })}
      set={set}
      exercise={exercise}
      stepG={block.stepG}
      note={block.target ? t('history.targetNote') : undefined}
      busy={correct.isPending}
      problem={
        correct.isError && (
          <ErrorNotice
            error={correct.error}
            texts={{ network: correct.variables.type === 'delete' ? 'history.deleteLost' : 'history.saveLost' }}
          />
        )
      }
      onClose={onClose}
      onSave={(values) => correct.mutate({ type: 'save', values })}
      onDelete={isNew ? undefined : () => correct.mutate({ type: 'delete' })}
    />
  );
}
