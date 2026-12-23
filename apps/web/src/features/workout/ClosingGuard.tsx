import { useEffect } from 'react';
import { useUnsavedStore } from '../../unsavedWork';
import { leftSets } from './personSets';

/**
 * Closing the app loses the sets that are not saved, so the browser asks first, if it can. On every
 * screen, also where someone has to sign in again: their sets are still waiting then.
 */
export function ClosingGuard() {
  const store = useUnsavedStore();
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => {
      if (leftSets(store)?.read().length) event.preventDefault();
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [store]);
  return null;
}
