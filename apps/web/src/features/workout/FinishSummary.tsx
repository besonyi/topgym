import type { ExerciseSummary, FinishSummary as Summary, WorkoutView } from '@topgym/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDuration } from '../../format';
import { listNames } from '../programs/dayNames';
import { describeChanges } from './changeText';
import styles from './FinishSummary.module.css';
import { workingSets } from './progress';

interface FinishSummaryProps {
  /** Finished, as it is now. */
  workout: WorkoutView & { finishedAt: string };
  /** What it did to the targets; undefined when that could not be loaded. */
  summary?: Summary;
  exercises: Map<string, ExerciseSummary>;
  /** Shown in place of the targets then. */
  instead?: ReactNode;
}

/** What came of a workout: how much was done, and what each target is now. */
export function FinishSummary({ workout, summary, exercises, instead }: FinishSummaryProps) {
  const { t } = useTranslation();
  const all = workout.blocks.reduce((sum, { sets }) => sum + sets.length, 0);
  const working = workout.blocks.reduce((sum, block) => sum + workingSets(block).length, 0);
  const { sentences, unchanged } = summary ? describeChanges(summary, exercises) : { sentences: [], unchanged: [] };
  return (
    <>
      <dl className={styles.figures}>
        <Figure name={t('summary.sets')} value={working} />
        {all > working && <Figure name={t('summary.warmUps')} value={all - working} />}
        <Figure name={t('summary.time')} value={formatDuration(workout.startedAt, workout.finishedAt)} />
      </dl>
      {instead}
      {(sentences.length > 0 || unchanged.length > 0) && (
        <section className={styles.targets}>
          <h2>{t('summary.targets')}</h2>
          {sentences.length > 0 && (
            <ul>
              {sentences.map(({ text, isHit }, at) => (
                <li key={at} className={isHit ? styles.hit : undefined}>
                  {text}
                </li>
              ))}
            </ul>
          )}
          {unchanged.length > 0 && <p className="quiet">{t('summary.unchanged', { names: listNames(unchanged) })}</p>}
        </section>
      )}
    </>
  );
}

function Figure({ name, value }: { name: string; value: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}
