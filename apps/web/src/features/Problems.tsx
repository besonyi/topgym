import { useTranslation } from 'react-i18next';
import { Button, ButtonLink } from '../components/Button';
import { Page } from '../components/Page';

/** For an address that no screen has, or that this person may not see. */
export function NotFound() {
  const { t } = useTranslation();
  return (
    <Page title={t('notFound.title')} floor={<ButtonLink to="/">{t('notFound.home')}</ButtonLink>}>
      <p>{t('notFound.text')}</p>
    </Page>
  );
}

/** When a screen fails to render; a fresh start is the only thing left to offer. */
export function Crashed() {
  const { t } = useTranslation();
  return (
    <Page
      title={t('app.name')}
      floor={<Button onClick={() => window.location.assign('/')}>{t('errors.reload')}</Button>}
    >
      <p role="alert">{t('errors.crashed')}</p>
    </Page>
  );
}
