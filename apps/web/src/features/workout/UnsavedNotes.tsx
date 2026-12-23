import { useTranslation } from 'react-i18next';
import { ButtonLink } from '../../components/Button';
import { ProblemIcon } from '../../components/icons';
import { isLostOnClosing, useUnsavedSets } from './personSets';
import styles from './UnsavedSets.module.css';

/** On other screens: how many sets could not be saved, and the way to them. */
export function UnsavedNotes() {
  const { t } = useTranslation();
  const failed = useUnsavedSets().map(({ workoutId, pending }) => ({
    workoutId,
    // Not those that are on their way for the first time.
    count: pending.filter(({ error }) => error !== undefined).length,
    isLost: isLostOnClosing(pending),
  }));
  return failed
    .filter(({ count }) => count > 0)
    .map(({ workoutId, count, isLost }) => (
      <section key={workoutId} className={styles.unsaved}>
        <div className={styles.entry}>
          <div className={styles.text}>
            <ProblemIcon />
            <p role="alert">{t('unsaved.count', { count })}</p>
          </div>
          <ButtonLink to={`/workout/${workoutId}`} className={styles.show}>
            {t('unsaved.show')}
          </ButtonLink>
        </div>
        {isLost && <p className={styles.why}>{t('unsaved.closing')}</p>}
      </section>
    ));
}
