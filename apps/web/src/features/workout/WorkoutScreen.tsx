import { useTranslation } from 'react-i18next';
import { Page } from '../../components/Page';

/** Placeholder; the workout in progress replaces it. */
export function WorkoutScreen() {
  const { t } = useTranslation();
  return (
    <Page title={t('workout.title')} back="/">
      <p>{t('common.notReady')}</p>
    </Page>
  );
}
