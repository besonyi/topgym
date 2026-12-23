import { useTranslation } from 'react-i18next';
import { Page } from '../../components/Page';

/** Placeholder; the program list replaces it. */
export function ProgramsScreen() {
  const { t } = useTranslation();
  return (
    <Page title={t('tabs.programs')}>
      <p>{t('common.notReady')}</p>
    </Page>
  );
}
