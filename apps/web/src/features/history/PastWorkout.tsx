import { useTranslation } from 'react-i18next';
import { Page } from '../../components/Page';

/** Placeholder; a finished workout replaces it. */
export function PastWorkout() {
  const { t } = useTranslation();
  return (
    <Page title={t('history.title')} back="/">
      <p>{t('common.notReady')}</p>
    </Page>
  );
}
