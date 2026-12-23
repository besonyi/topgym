import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { BackIcon, ProgramsIcon } from '../../components/icons';
import styles from './WorkoutHeader.module.css';

interface WorkoutHeaderProps {
  /** Of the exercise on screen, from 1; none before there is one. */
  place?: number;
  count: number;
  onOpen: () => void;
}

/** Leaving the workout, which goes on, and all of its exercises. */
export function WorkoutHeader({ place, count, onOpen }: WorkoutHeaderProps) {
  const { t } = useTranslation();
  return (
    <div className={styles.header}>
      <Link to="/">
        <BackIcon />
        {t('workout.home')}
      </Link>
      <button
        type="button"
        aria-label={place === undefined ? undefined : t('workout.placeLabel', { place, count })}
        onClick={onOpen}
      >
        {place === undefined ? t('workout.title') : t('workout.place', { place, count })}
        <ProgramsIcon />
      </button>
    </div>
  );
}
