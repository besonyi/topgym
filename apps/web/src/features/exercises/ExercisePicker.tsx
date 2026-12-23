import type { ExerciseSummary } from '@topgym/shared';
import { useState } from 'react';
import { Row } from '../../components/Row';
import { exerciseDetail, ExerciseSearch, START } from './ExerciseSearch';

interface ExercisePickerProps {
  onPick: (exercise: ExerciseSummary) => void;
}

/** Search and pick one exercise. Goes into a `Sheet` with `tall`. */
export function ExercisePicker({ onPick }: ExercisePickerProps) {
  const [search, setSearch] = useState(START);
  return (
    <ExerciseSearch
      search={search}
      onSearch={setSearch}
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
