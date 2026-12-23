import { useTranslation } from 'react-i18next';
import { Page } from '../../components/Page';

/** Placeholder; the exercise list replaces it. */
export function ExercisesScreen() {
  const { t } = useTranslation();
  return (
    <Page title={t('tabs.exercises')}>
      <p>{t('common.notReady')}</p>
    </Page>
  );
}
