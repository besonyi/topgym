import type { ExerciseSummary } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { ProblemIcon } from '../../components/icons';
import { formatTarget } from '../../format';
import styles from './BlockEditor.module.css';
import { listNames } from './dayNames';
import { daysSharing, sharerOf, withBlock, type Draft, type DraftBlock, type DraftWorkout } from './draft';

interface SharingNoteProps {
  draft: Draft;
  planned: DraftWorkout;
  /** As it is in the draft, or new. */
  block: DraftBlock;
  /** As the fields have it now. */
  changed: DraftBlock;
  /** Whether that makes it the same as another one in this planned workout. */
  isTwice: boolean;
  exercise: ExerciseSummary;
}

/** Whether the target is shared, and what follows from that. Only where the program has the exercise twice. */
export function SharingNote({ draft, planned, block, changed, isTwice, exercise }: SharingNoteProps) {
  const { t } = useTranslation();
  const isElsewhere = draft.plannedWorkouts.some(({ blocks }) =>
    blocks.some(({ key, exerciseId }) => exerciseId === block.exerciseId && key !== block.key),
  );
  if (!isElsewhere) return null;

  const days = daysSharing(withBlock(draft, planned.key, changed), changed);
  const sharedBefore = sharerOf(draft, block);
  let text = t('block.own');
  if (isTwice) text = t('block.duplicate', { day: planned.name });
  else if (days.length > 0) text = t('block.shared', { days: listNames(days) });
  else if (sharedBefore) {
    const { work, weight } = formatTarget(sharedBefore.values, exercise);
    text = t('block.left', {
      // Kept together, so that no line ends within "3 × 8".
      target: (weight ? `${work}, ${weight}` : work).replaceAll(' ', '\u00a0'),
      days: listNames(daysSharing(draft, block)),
    });
  }
  return (
    <p
      role="status"
      // Where Done leads when it cannot take the block.
      tabIndex={isTwice ? -1 : undefined}
      data-wrong={isTwice || undefined}
      className={`${styles.sharing} ${isTwice ? styles.problem : ''}`}
    >
      {isTwice && <ProblemIcon />}
      {text}
    </p>
  );
}
