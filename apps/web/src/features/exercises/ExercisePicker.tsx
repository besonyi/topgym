import type { ExerciseSummary, TargetValues } from '@topgym/shared';
import { useState } from 'react';
import { Row } from '../../components/Row';
import { exerciseDetail, ExerciseSearch, START } from './ExerciseSearch';

interface ExercisePickerProps {
  onPick: (exercise: ExerciseSummary) => void;
  /** Only exercises whose target counts reps, or only those that are held: for a swap that keeps the target. */
  kind?: TargetValues['kind'];
}

const isHeld = ({ measure }: ExerciseSummary) => measure === 'duration';
const ONLY = { hold: isHeld, reps: (exercise: ExerciseSummary) => !isHeld(exercise) };

/** Search and pick one exercise. Goes into a `Sheet` with `tall`. */
export function ExercisePicker({ onPick, kind }: ExercisePickerProps) {
  const [search, setSearch] = useState(START);
  return (
    <ExerciseSearch
      search={search}
      onSearch={setSearch}
      only={kind && ONLY[kind]}
      row={(exercise) => (
        <Row
          key={exercise.id}
          title={exercise.nameEn}
          detail={exerciseDetail(exercise)}
          onClick={() => onPick(exercise)}
        />
      )}
    />
  );
}
