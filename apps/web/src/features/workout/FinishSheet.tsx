import type { WorkoutView } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { hasCode } from '../../api';
import { Button } from '../../components/Button';
import { ErrorNotice } from '../../components/Notice';
import { Sheet } from '../../components/Sheet';
import { strayOf } from './pendingSets';
import type { Saving } from './personSets';
import { setsLeft } from './progress';
import { NotAllSaved, type EndWorkout } from './useEndWorkout';

interface FinishSheetProps {
  workout: WorkoutView;
  saving: Saving;
  finish: EndWorkout['finish'];
  discard: EndWorkout['discard'];
  onClose: () => void;
}

/** What stands between someone and a finished workout: unsaved sets, no sets, or sets that are left. */
export function FinishSheet({ workout, saving, finish, discard, onClose }: FinishSheetProps) {
  const { t } = useTranslation();
  const { pending } = saving;
  const unsaved = pending.length;
  const isEmpty = hasCode(finish.error, 'empty_workout') || workout.blocks.every(({ sets }) => sets.length === 0);
  const left = setsLeft(workout);

  if (unsaved > 0) {
    const inPlace = pending.filter((one) => !strayOf(workout, one));
    return (
      <Sheet title={t('finish.unsavedTitle')} onClose={onClose}>
        <p role="status">{t('finish.unsavedText', { count: unsaved })}</p>
        {inPlace.length < unsaved && <p>{t('finish.strayText')}</p>}
        {inPlace.length > 0 && (
          <Button variant="primary" busy={inPlace.every(({ state }) => state === 'saving')} onClick={saving.retryAll}>
            {inPlace.length > 1 ? t('unsaved.retryAll') : t('unsaved.retry')}
          </Button>
        )}
        <Button onClick={onClose}>{t('finish.goOn')}</Button>
      </Sheet>
    );
  }
  if (isEmpty) {
    return (
      <Sheet title={t('finish.emptyTitle')} onClose={onClose}>
        <p>{t('finish.emptyText')}</p>
        <Button variant="primary" onClick={onClose}>
          {t('finish.goOn')}
        </Button>
        {discard.isError && <ErrorNotice error={discard.error} />}
        {/* There is nothing to lose, so nothing more to ask. */}
        <Button busy={discard.isPending} onClick={() => discard.mutate()}>
          {t('workout.discard')}
        </Button>
      </Sheet>
    );
  }
  return (
    <Sheet title={left > 0 ? t('finish.leftTitle') : t('finish.readyTitle')} onClose={onClose}>
      {left > 0 && (
        <p>
          {t('finish.leftText', { count: left })} {t('finish.leftRule')}
        </p>
      )}
      {finish.isError && !(finish.error instanceof NotAllSaved) && <ErrorNotice error={finish.error} />}
      <Button variant="primary" busy={finish.isPending} onClick={() => finish.mutate()}>
        {left > 0 ? t('finish.anyway') : t('workout.finish')}
      </Button>
      <Button onClick={onClose}>{t('finish.goOn')}</Button>
    </Sheet>
  );
}
