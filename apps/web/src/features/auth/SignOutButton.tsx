import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { ErrorNotice } from '../../components/Notice';
import { Sheet } from '../../components/Sheet';
import { countUnsaved, type PersonSets } from '../workout/personSets';
import { useSignOut } from './useSignOut';

/** Signs out. While sets are not saved it asks first, because signing out forgets them. */
export function SignOutButton({ sets }: { sets: PersonSets }) {
  const { t } = useTranslation();
  const signOut = useSignOut();
  const unsaved = useSyncExternalStore(sets.subscribe, sets.read);
  const [isAsking, setIsAsking] = useState(false);
  const ask = () => {
    // Another tab may have stored one that this one does not know yet.
    sets.readAgain();
    if (countUnsaved(sets.read()) > 0) setIsAsking(true);
    else signOut.mutate();
  };
  const problem = signOut.isError && <ErrorNotice error={signOut.error} />;
  return (
    <>
      {!isAsking && problem}
      <Button busy={signOut.isPending} onClick={ask}>
        {t('settings.signOut')}
      </Button>
      {isAsking && (
        <Sheet title={t('signOut.title')} onClose={() => setIsAsking(false)}>
          <p>{t('signOut.text', { count: countUnsaved(unsaved) })}</p>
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
