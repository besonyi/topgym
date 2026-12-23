import { useTranslation } from 'react-i18next';
import { Page } from '../../components/Page';
import { Row } from '../../components/Row';
import { useListSearch } from './ExerciseArea';
import { exerciseDetail, ExerciseSearch } from './ExerciseSearch';

/** All exercises; each leads to its own screen. */
export function ExerciseList() {
  const { t } = useTranslation();
  const search = useListSearch();
  return (
    <Page title={t('tabs.exercises')}>
      <ExerciseSearch
        {...search}
        row={(exercise) => (
          <Row
            key={exercise.id}
            title={exercise.nameEn}
            detail={exerciseDetail(exercise)}
            to={`/exercises/${exercise.id}`}
          />
        )}
      />
    </Page>
  );
}
