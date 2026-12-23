import { PROGRAM_LIMITS, type ExerciseSummary } from '@topgym/shared';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { ProblemIcon } from '../../components/icons';
import { Row, Rows } from '../../components/Row';
import { formatTarget } from '../../format';
import { listNames } from './dayNames';
import { daysSharing, type Draft, type DraftBlock, type DraftWorkout } from './draft';
import styles from './PlannedWorkoutSection.module.css';

interface PlannedWorkoutSectionProps {
  draft: Draft;
  planned: DraftWorkout;
  exercises: Map<string, ExerciseSummary>;
  /** The blocks that are there twice with the same target. */
  twice: Set<string>;
  /** Whether to mark what keeps the program from being saved. */
  tried: boolean;
  onChange: () => void;
  onAdd: () => void;
  onOpen: (block: DraftBlock) => void;
}

/** One planned workout in the editor: its blocks, each of which opens. */
export function PlannedWorkoutSection(props: PlannedWorkoutSectionProps) {
  const { draft, planned, exercises, twice, tried, onChange, onAdd, onOpen } = props;
  const { t } = useTranslation();
  const id = useId();
  const { name, blocks } = planned;
  const nameOf = ({ exerciseId }: DraftBlock) => exercises.get(exerciseId)?.nameEn ?? t('editor.unknownExercise');
  const isEmpty = blocks.length === 0;
  const { max } = PROGRAM_LIMITS.blocks;
  const repeated = tried ? blocks.find(({ key }) => twice.has(key)) : undefined;

  const detail = (block: DraftBlock) => {
    const exercise = exercises.get(block.exerciseId);
    if (!exercise) return undefined;
    const { work, weight } = formatTarget(block.values, exercise);
    const days = daysSharing(draft, block);
    return (
      <>
        <span className={styles.target}>{weight ? `${work}, ${weight}` : work}</span>
        {days.length > 0 && <span className={styles.shared}>{t('editor.sharedWith', { days: listNames(days) })}</span>}
      </>
    );
  };

  return (
    <section aria-labelledby={id} className={styles.section}>
      <div className={styles.head}>
        <h2 id={id}>{name}</h2>
        <Button variant="quiet" aria-label={t('editor.changeDayLabel', { name })} onClick={onChange}>
          {t('editor.changeDay')}
        </Button>
      </div>
      {!isEmpty && (
        <Rows>
          {blocks.map((block) => (
            <Row
              key={block.key}
              title={nameOf(block)}
              detail={detail(block)}
              onClick={() => exercises.has(block.exerciseId) && onOpen(block)}
            />
          ))}
        </Rows>
      )}
      {repeated && (
        <p tabIndex={-1} data-wrong className={styles.problem}>
          <ProblemIcon />
          {t('editor.duplicate', { name: nameOf(repeated) })}
        </p>
      )}
      {blocks.length < max ? (
        <Button
          aria-label={t('editor.addExerciseLabel', { name })}
          aria-describedby={tried && isEmpty ? `${id}-empty` : undefined}
          data-wrong={isEmpty || undefined}
          onClick={onAdd}
        >
          {t('editor.addExercise')}
        </Button>
      ) : (
        <p className={styles.note}>{t('editor.fullDay', { max })}</p>
      )}
      {tried && isEmpty && (
        <p id={`${id}-empty`} className={styles.problem}>
          <ProblemIcon />
          {t('editor.emptyDay')}
        </p>
      )}
    </section>
  );
}
