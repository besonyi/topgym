import { useTranslation } from 'react-i18next';
import styles from './Loading.module.css';

/** Appears only when waiting takes long enough to notice. */
export function Loading() {
  const { t } = useTranslation();
  return (
    <div role="status" className={styles.loading}>
      <span className="visually-hidden">{t('app.loading')}</span>
      <i />
      <i />
      <i />
    </div>
  );
}
