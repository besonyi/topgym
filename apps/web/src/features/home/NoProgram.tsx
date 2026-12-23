import { useTranslation } from 'react-i18next';
import styles from './Home.module.css';

/** Home before there is an active program: what one is for, and that it is not needed to train. */
export function NoProgram({ hasPrograms }: { hasPrograms: boolean }) {
  const { t } = useTranslation();
  return (
    <section className={styles.lead}>
      <h2>{hasPrograms ? t('home.noActiveTitle') : t('home.noProgramTitle')}</h2>
      <p>{hasPrograms ? t('home.noActiveText') : t('home.noProgramText')}</p>
      <p>{t('home.noProgramHint')}</p>
    </section>
  );
}
