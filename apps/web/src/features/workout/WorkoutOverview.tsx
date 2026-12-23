import type { ExerciseSummary, WorkoutBlockView, WorkoutView } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { Row, Rows } from '../../components/Row';
import { Sheet } from '../../components/Sheet';
import { workingSets } from './progress';

interface WorkoutOverviewProps {
  title: string;
  workout: WorkoutView;
  exercises: Map<string, ExerciseSummary>;
  currentId?: string;
  onClose: () => void;
  onGo: (id: string) => void;
  onAdd: () => void;
  onFinish: () => void;
  onDiscard: () => void;
}

/** All exercises of the workout, to go to any of them, and the ways to end it. */
export function WorkoutOverview(props: WorkoutOverviewProps) {
  const { title, workout, exercises, currentId, onClose, onGo, onAdd, onFinish, onDiscard } = props;
  const { t } = useTranslation();
  const detail = (block: WorkoutBlockView) => {
    const done = workingSets(block).length;
    return block.target ? t('workout.setsOf', { done, count: block.target.sets }) : t('workout.sets', { count: done });
  };
  return (
    <Sheet title={title} onClose={onClose}>
      {workout.blocks.length > 0 && (
        <Rows>
          {workout.blocks.map((block) => (
            <Row
              key={block.id}
              title={exercises.get(block.exerciseId)?.nameEn ?? t('editor.unknownExercise')}
              detail={detail(block)}
              isCurrent={block.id === currentId}
              onClick={() => onGo(block.id)}
            />
          ))}
        </Rows>
      )}
      {workout.blocks.length > 0 && <Button onClick={onAdd}>{t('workout.addExercise')}</Button>}
      <Button onClick={onFinish}>{t('workout.finish')}</Button>
      <Button variant="quiet" onClick={onDiscard}>
        {t('workout.discard')}
      </Button>
    </Sheet>
  );
}
