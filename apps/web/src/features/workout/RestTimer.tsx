import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatClock } from '../../format';
import styles from './RestTimer.module.css';
import { remainingSeconds, REST_STEP_S, type Rest } from './restTimer';

interface RestTimerProps {
  rest: Rest;
  onAdd: (seconds: number) => void;
  onStop: () => void;
}

/** The time left until the next set. It only informs: the set can be logged at any time. */
export function RestTimer({ rest: { endsAt, isOver }, onAdd, onStop }: RestTimerProps) {
  const { t } = useTranslation();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (isOver) return;
    const look = () => setNow(Date.now());
    look();
    const timer = setInterval(look, 250);
    return () => clearInterval(timer);
  }, [endsAt, isOver]);

  if (isOver) {
    return (
      <div className={`${styles.rest} ${styles.over}`}>
        <p>{t('rest.over')}</p>
        <button type="button" onClick={onStop}>
          {t('rest.hide')}
        </button>
      </div>
    );
  }
  return (
    <div className={styles.rest}>
      <p role="timer" aria-label={t('rest.label')} className="figure">
        {formatClock(remainingSeconds(endsAt, now))}
      </p>
      <button type="button" className="figure" aria-label={t('rest.less', { count: REST_STEP_S })} onClick={() => onAdd(-REST_STEP_S)}>
        −{t('units.seconds', { value: REST_STEP_S })}
      </button>
      <button type="button" className="figure" aria-label={t('rest.more', { count: REST_STEP_S })} onClick={() => onAdd(REST_STEP_S)}>
        +{t('units.seconds', { value: REST_STEP_S })}
      </button>
      <button type="button" aria-label={t('rest.skipLabel')} onClick={onStop}>
        {t('rest.skip')}
      </button>
    </div>
  );
}
