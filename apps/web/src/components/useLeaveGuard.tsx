import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useBlocker } from 'react-router';
import { Button } from './Button';
import { Sheet } from './Sheet';

/**
 * Asks before the person leaves the screen with something unsaved: over a link, the browser's back,
 * or a reload, where the browser asks in its own words. Show `question` on the screen, and use
 * `leave` for going on after saving. `onLeave` is called when they go, one way or the other. When
 * the sign-in ends the screen just goes, without a question and without `onLeave`.
 */
export function useLeaveGuard(
  unsaved: boolean,
  onLeave: () => void,
): { question: ReactNode; leave: (go: () => void) => void } {
  const { t } = useTranslation();
  const free = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      unsaved && !free.current && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);

  const proceed = () => {
    onLeave();
    blocker.proceed?.();
  };
  return {
    question: blocker.state === 'blocked' && (
      <Sheet title={t('leave.title')} onClose={blocker.reset}>
        <p>{t('leave.text')}</p>
        <Button variant="primary" onClick={blocker.reset}>
          {t('leave.stay')}
        </Button>
        <Button onClick={proceed}>{t('leave.leave')}</Button>
      </Sheet>
    ),
    leave: (go) => {
      free.current = true;
      onLeave();
      go();
    },
  };
}
