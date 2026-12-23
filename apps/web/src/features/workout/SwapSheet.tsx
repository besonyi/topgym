import type { ExerciseSummary, WorkoutBlockView, WorkoutView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hasCode } from '../../api';
import { Button } from '../../components/Button';
import { Choice } from '../../components/Choice';
import { ErrorNotice, Notice } from '../../components/Notice';
import { Sheet } from '../../components/Sheet';
import { exerciseDetail } from '../exercises/ExerciseSearch';
import { ExercisePicker } from '../exercises/ExercisePicker';
import type { BlockChanges } from './useBlockChanges';

interface SwapSheetProps {
  workout: WorkoutView;
  block: WorkoutBlockView;
  name: string;
  changes: BlockChanges;
  onClose: () => void;
  /** Adds an exercise after this one instead: the given one, or one still to be chosen. */
  onAdd: (exercise?: ExerciseSummary) => void;
}

type Scope = 'today' | 'always';

/** Another exercise in the place of one that has no sets yet: for today, or in the program as well. */
export function SwapSheet({ workout, block, name, changes, onClose, onAdd }: SwapSheetProps) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<ExerciseSummary>();
  const [scope, setScope] = useState<Scope>('today');
  const { isPending, error } = changes;
  const title = t('swap.title', { name });
  // One that was added today has neither a target nor another exercise before it.
  const isPlanned = workout.programId !== null && (block.target !== null || block.swapped);

  if (block.sets.length > 0 || hasCode(error, 'block_has_sets')) {
    const add = picked ? t('swap.addInstead', { name: picked.nameEn }) : t('swap.addOther');
    return (
      <Sheet key="sets" title={title} onClose={onClose}>
        <Notice tone="problem">{t('swap.hasSets')}</Notice>
        {error !== null && !hasCode(error, 'block_has_sets') && <ErrorNotice error={error} />}
        <Button variant="primary" busy={isPending} onClick={() => onAdd(picked)}>
          {add}
        </Button>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
      </Sheet>
    );
  }
  if (!picked) {
    return (
      <Sheet key="pick" title={title} onClose={onClose} tall>
        <ExercisePicker onPick={setPicked} />
      </Sheet>
    );
  }

  const swap = async () => {
    if (await changes.swap(block.id, { exerciseId: picked.id, permanent: scope === 'always' })) onClose();
  };
  return (
    <Sheet key="confirm" title={title} onClose={onClose}>
      <div>
        <p>{t('swap.with', { name: picked.nameEn })}</p>
        <p className="quiet">{exerciseDetail(picked)}</p>
      </div>
      {isPlanned && (
        <Choice<Scope>
          label={t('swap.scope')}
          value={scope}
          onChange={(value) => {
            changes.reset();
            setScope(value);
          }}
          options={[
            { value: 'today', label: t('swap.today'), text: t('swap.todayText') },
            { value: 'always', label: t('swap.always'), text: t('swap.alwaysText') },
          ]}
        />
      )}
      {error !== null && (
        <ErrorNotice
          error={error}
          texts={{
            measure_mismatch: 'swap.mismatch',
            duplicate_block: 'swap.duplicate',
            program_changed: 'swap.changed',
            ...(scope === 'always' && { validation: 'swap.notPlanned' }),
          }}
        />
      )}
      <Button variant="primary" busy={isPending} onClick={() => void swap()}>
        {t('swap.confirm')}
      </Button>
      <Button
        onClick={() => {
          changes.reset();
          setPicked(undefined);
        }}
      >
        {t('swap.other')}
      </Button>
    </Sheet>
  );
}
