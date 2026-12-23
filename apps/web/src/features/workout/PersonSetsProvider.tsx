import { useEffect, useLayoutEffect, type ReactNode } from 'react';
import { useSignInNumber } from '../../signInScope';
import { PersonSetsContext, useLeftSets } from './personSets';

/**
 * Sends the unsaved sets of the signed-in person again, whichever screen they are on: after signing
 * in again, and when the connection or the person comes back.
 */
export function PersonSetsProvider({ children }: { children: ReactNode }) {
  const sets = useLeftSets();
  const signIn = useSignInNumber();

  // Before the effects of the screens: what they send must not go to the queue of the last sign-in.
  useLayoutEffect(() => sets.resume(signIn), [sets, signIn]);
  useEffect(() => {
    const visible = () => document.visibilityState === 'visible' && sets.reconnected();
    window.addEventListener('online', sets.reconnected);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('online', sets.reconnected);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [sets]);
  return <PersonSetsContext value={sets}>{children}</PersonSetsContext>;
}
