import type { WorkoutView } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { ErrorNotice } from '../../components/Notice';
import { Sheet } from '../../components/Sheet';
import type { EndWorkout } from './useEndWorkout';

interface DiscardSheetProps {
  workout: WorkoutView;
  /** Sets that wait for a decision and are in none of its exercises. */
  strays: number;
  discard: EndWorkout['discard'];
  onClose: () => void;
}

export function DiscardSheet({ workout, strays, discard, onClose }: DiscardSheetProps) {
  const { t } = useTranslation();
  const count = workout.blocks.reduce((sum, { sets }) => sum + sets.length, strays);
  return (
    <Sheet title={t('discard.title')} onClose={onClose}>
      <p>
        {t('discard.text', { count })} {workout.programId !== null && t('discard.program')}
      </p>
      {discard.isError && <ErrorNotice error={discard.error} />}
      {/* Not in the accent: this is not what to do next. */}
      <Button busy={discard.isPending} onClick={() => discard.mutate()}>
        {t('workout.discard')}
      </Button>
      <Button onClick={onClose}>{t('discard.keep')}</Button>
    </Sheet>
  );
}
