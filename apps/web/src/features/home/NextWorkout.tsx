import type { ExerciseSummary, PlannedWorkoutView, ProgramView } from '@topgym/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { MoreIcon } from '../../components/icons';
import { formatTarget } from '../../format';
import styles from './NextWorkout.module.css';
import { ProgramProgress } from './ProgramProgress';

interface NextWorkoutProps {
  program: ProgramView;
  planned: PlannedWorkoutView;
  index: number;
  /** Shown in full. */
  chosen: boolean;
  /** Undefined while there is a workout in progress: then this one cannot be started or skipped. */
  onSkip?: () => void;
  /** Only where there is something to choose from. */
  onChoose?: () => void;
  /** Undefined until they are loaded. */
  exercises?: Map<string, ExerciseSummary>;
  /** Shown in place of the blocks when the exercises could not be loaded. */
  instead?: ReactNode;
}

/** The next planned workout of one active program. */
export function NextWorkout({ program, planned, index, chosen, onSkip, onChoose, exercises, instead }: NextWorkoutProps) {
  const { t } = useTranslation();
  return (
    <section className={`${styles.next} ${chosen ? styles.chosen : ''}`}>
      <div className={styles.head}>
        <h2>
          {onChoose ? (
            <button type="button" aria-expanded={chosen} onClick={onChoose}>
              {planned.name}
              {!chosen && <MoreIcon />}
            </button>
          ) : (
            planned.name
          )}
        </h2>
        <p className={styles.place}>
          <span>{program.name}</span>
          <span className={styles.week}>{t('home.week', { week: program.week, weeks: program.weeks })}</span>
        </p>
        <ProgramProgress program={program} index={index} lit={chosen && onSkip !== undefined} />
      </div>
      {chosen && !exercises && (instead || <LoadingBlocks count={planned.blocks.length} />)}
      {chosen && exercises && (
        <ul className={styles.blocks}>
          {planned.blocks.map((block) => (
            <PlannedBlock key={block.id} values={block.values} exercise={exercises.get(block.exerciseId)} />
          ))}
        </ul>
      )}
      {chosen && onSkip && (
        <Button variant="quiet" className={styles.skip} onClick={onSkip}>
          {t('skip.open')}
        </Button>
      )}
    </section>
  );
}

interface PlannedBlockProps {
  values: PlannedWorkoutView['blocks'][number]['values'];
  exercise?: ExerciseSummary;
}

function PlannedBlock({ values, exercise }: PlannedBlockProps) {
  // Without the exercise there is no telling what its numbers mean.
  const target = exercise && formatTarget(values, exercise);
  return (
    <li className={styles.block}>
      <span className={styles.exercise}>{exercise?.nameEn}</span>
      <span className="figure">{target?.work}</span>
      <span className={`figure ${styles.weight}`}>{target?.weight}</span>
    </li>
  );
}

/** As many rows as there will be, so that nothing moves when the names arrive. */
function LoadingBlocks({ count }: { count: number }) {
  const { t } = useTranslation();
  return (
    <div role="status" className={styles.blocks}>
      <span className="visually-hidden">{t('app.loading')}</span>
      {Array.from({ length: count }, (_, at) => (
        <div key={at} className={`${styles.block} ${styles.loading}`} />
      ))}
    </div>
  );
}
