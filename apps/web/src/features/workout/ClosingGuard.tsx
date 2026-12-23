import { useEffect } from 'react';
import { useUnsavedStore } from '../../unsavedWork';
import { isLostOnClosing, leftSets } from './personSets';

/**
 * Closing the app loses the sets that the phone could not store, so the browser asks first, if it
 * can. On every screen, also where someone has to sign in again: their sets are still waiting then.
 */
export function ClosingGuard() {
  const store = useUnsavedStore();
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => {
      if (leftSets(store)?.read().some(({ pending }) => isLostOnClosing(pending))) event.preventDefault();
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [store]);
  return null;
}
