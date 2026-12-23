import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { ExerciseHistory } from '../history/ExerciseHistory';
import { NotFound } from '../Problems';
import styles from './ExerciseScreen.module.css';
import { useExercisesById } from './useExercisesById';

/** `/exercises/:id`: what an exercise is, and what this person did of it. */
export function ExerciseScreen() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { data, error, isFetching, refetch } = useExercisesById();
  if (!data) {
    return (
      <Page title={t('tabs.exercises')} hideTitle back="/exercises">
        {error ? <ErrorNotice error={error} onRetry={() => void refetch()} retrying={isFetching} /> : <Loading />}
      </Page>
    );
  }
  const exercise = data.get(id!);
  if (!exercise) return <NotFound />;

  const facts = [
    { name: t('exercise.muscles'), items: exercise.primaryMuscles },
    { name: t('exercise.alsoWorks'), items: exercise.secondaryMuscles },
    { name: t('exercise.equipment'), items: exercise.equipment },
  ];
  return (
    <Page title={exercise.nameEn} back="/exercises">
      <dl className={styles.facts}>
        {facts
          .filter(({ items }) => items.length > 0)
          .map(({ name, items }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{items.join(', ')}</dd>
            </div>
          ))}
      </dl>
      <ExerciseHistory key={exercise.id} exercise={exercise} />
    </Page>
  );
}
