import { useTranslation } from 'react-i18next';
import styles from './WarmUpToggle.module.css';

interface WarmUpToggleProps {
  isOn: boolean;
  onChange: (isOn: boolean) => void;
}

/** Marks a set as preparation: it does not count towards the sets of the target. */
export function WarmUpToggle({ isOn, onChange }: WarmUpToggleProps) {
  const { t } = useTranslation();
  return (
    <button type="button" className={styles.toggle} aria-pressed={isOn} onClick={() => onChange(!isOn)}>
      {t('set.warmUp')}
    </button>
  );
}
