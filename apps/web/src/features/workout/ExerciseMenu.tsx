import type { WorkoutBlockView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { ErrorNotice } from '../../components/Notice';
import { Sheet } from '../../components/Sheet';
import type { BlockChanges } from './useBlockChanges';

interface ExerciseMenuProps {
  block: WorkoutBlockView;
  name: string;
  /** Its place in the workout, from 0. */
  index: number;
  count: number;
  changes: BlockChanges;
  onClose: () => void;
  onSwap: () => void;
  onAdd: () => void;
  onRemoved: () => void;
}

/** What can be done with one exercise of the workout. */
export function ExerciseMenu(props: ExerciseMenuProps) {
  const { block, name, index, count, changes, onClose, onSwap, onAdd, onRemoved } = props;
  const { t } = useTranslation();
  const [isAsking, setIsAsking] = useState(false);
  const { isPending: busy, error } = changes;
  const problem = error !== null && <ErrorNotice error={error} />;
  const remove = async () => {
    if (await changes.remove(block.id)) onRemoved();
  };

  if (isAsking) {
    return (
      <Sheet key="remove" title={t('exerciseMenu.removeTitle', { name })} onClose={onClose}>
        <p>{t('exerciseMenu.removeText', { count: block.sets.length })}</p>
        {problem}
        <Button busy={busy} onClick={() => void remove()}>
          {t('exerciseMenu.remove')}
        </Button>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
      </Sheet>
    );
  }
  return (
    <Sheet key="menu" title={name} onClose={onClose}>
      <p role="status">{t('exerciseMenu.place', { place: index + 1, count })}</p>
      {problem}
      <Button onClick={onSwap}>{t('exerciseMenu.swap')}</Button>
      <Button busy={busy} disabled={index === 0} onClick={() => void changes.move(block.id, index - 1)}>
        {t('exerciseMenu.up')}
      </Button>
      <Button busy={busy} disabled={index === count - 1} onClick={() => void changes.move(block.id, index + 1)}>
        {t('exerciseMenu.down')}
      </Button>
      <Button onClick={onAdd}>{t('workout.addExercise')}</Button>
      <Button busy={busy} onClick={() => (block.sets.length > 0 ? setIsAsking(true) : void remove())}>
        {t('exerciseMenu.remove')}
      </Button>
    </Sheet>
  );
}
