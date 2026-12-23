import { useEffect, useLayoutEffect, type ReactNode } from 'react';
import { useSignInNumber } from '../../signInScope';
import { usePerson } from '../auth/Gate';
import { PersonSetsContext, useLeftSets } from './personSets';

/**
 * Sends the unsaved sets of the signed-in person again, whichever screen they are on: when the app
 * is opened, after signing in again, when the connection or the person comes back, and when another
 * tab has stored or saved one.
 */
export function PersonSetsProvider({ children }: { children: ReactNode }) {
  const { id } = usePerson();
  const sets = useLeftSets(id);
  const signIn = useSignInNumber();

  // Before the effects of the screens: what they send must not go to the queue of the last sign-in.
  useLayoutEffect(() => sets.resume(signIn), [sets, signIn]);
  useEffect(() => {
    const visible = () => document.visibilityState === 'visible' && sets.reconnected();
    window.addEventListener('online', sets.reconnected);
    // A tab that is out of sight waits until it is looked at, so as not to send everything twice.
    window.addEventListener('storage', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('online', sets.reconnected);
      window.removeEventListener('storage', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [sets]);
  return <PersonSetsContext value={sets}>{children}</PersonSetsContext>;
}
