import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { ErrorNotice } from '../../components/Notice';
import { Sheet } from '../../components/Sheet';
import { useSignOut } from './useSignOut';

/** Signs out. While sets are not saved it asks first, because signing out forgets them. */
export function SignOutButton({ unsavedSets }: { unsavedSets: number }) {
  const { t } = useTranslation();
  const signOut = useSignOut();
  const [isAsking, setIsAsking] = useState(false);
  const problem = signOut.isError && <ErrorNotice error={signOut.error} />;
  return (
    <>
      {!isAsking && problem}
      <Button busy={signOut.isPending} onClick={() => (unsavedSets > 0 ? setIsAsking(true) : signOut.mutate())}>
        {t('settings.signOut')}
      </Button>
      {isAsking && (
        <Sheet title={t('signOut.title')} onClose={() => setIsAsking(false)}>
          <p>{t('signOut.text', { count: unsavedSets })}</p>
          {problem}
          <Button busy={signOut.isPending} onClick={() => signOut.mutate()}>
            {t('settings.signOut')}
          </Button>
          <Button onClick={() => setIsAsking(false)}>{t('signOut.stay')}</Button>
        </Sheet>
      )}
    </>
  );
}
