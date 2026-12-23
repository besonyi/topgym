import type { ExerciseSummary } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { Sheet } from '../../components/Sheet';
import { AddExercise } from './AddExercise';
import type { BlockChanges } from './useBlockChanges';

interface AddExerciseSheetProps {
  changes: BlockChanges;
  onPick: (exercise: ExerciseSummary) => void;
  onClose: () => void;
}

export function AddExerciseSheet({ changes, onPick, onClose }: AddExerciseSheetProps) {
  const { t } = useTranslation();
  return (
    <Sheet title={t('workout.addExercise')} onClose={onClose} tall>
      <AddExercise changes={changes} onPick={onPick} />
    </Sheet>
  );
}
