import type { Person } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { PasswordForm } from './PasswordForm';
import { useSignOut } from './useSignOut';

/** All that someone with a temporary password can do is replace it, or sign out. */
export function FirstPassword({ person }: { person: Person }) {
  const { t } = useTranslation();
  const signOut = useSignOut();
  return (
    <Page
      title={t('password.chooseTitle')}
      floor={
        <>
          <PasswordForm person={person} currentLabel={t('password.temporary')} />
          {signOut.isError && <ErrorNotice error={signOut.error} />}
          <Button busy={signOut.isPending} onClick={() => signOut.mutate()}>
            {t('settings.signOut')}
          </Button>
        </>
      }
    >
      <p>{t('password.chooseText')}</p>
    </Page>
  );
}
