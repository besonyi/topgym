import { useTranslation } from 'react-i18next';
import { Page } from '../../components/Page';

/** Placeholder; one exercise with its history replaces it. */
export function ExerciseScreen() {
  const { t } = useTranslation();
  return (
    <Page title={t('tabs.exercises')} back="/exercises">
      <p>{t('common.notReady')}</p>
    </Page>
  );
}
