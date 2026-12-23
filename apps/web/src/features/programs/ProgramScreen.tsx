import { useTranslation } from 'react-i18next';
import { Page } from '../../components/Page';

/** Placeholder; the program editor replaces it. */
export function ProgramScreen() {
  const { t } = useTranslation();
  return (
    <Page title={t('tabs.programs')} back="/programs">
      <p>{t('common.notReady')}</p>
    </Page>
  );
}
