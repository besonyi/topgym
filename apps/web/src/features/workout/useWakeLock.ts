import { useEffect } from 'react';

/** Keeps the screen on while this is there. A phone can refuse, for example on a low battery; then nothing happens. */
export function useWakeLock(): void {
  useEffect(() => {
    let isOpen = true;
    let lock: WakeLockSentinel | undefined;
    const ask = async () => {
      // The phone takes the lock back whenever the page is hidden.
      if (document.visibilityState !== 'visible') return;
      try {
        const given = await navigator.wakeLock.request('screen');
        void lock?.release().catch(() => {});
        lock = given;
        if (!isOpen) await given.release();
      } catch {
        // Refused, or not there at all.
      }
    };
    void ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      isOpen = false;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release().catch(() => {});
    };
  }, []);
}
