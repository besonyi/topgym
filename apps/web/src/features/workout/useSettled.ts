import { useLayoutEffect, useRef } from 'react';

/** A finger that lands twice does so within this time. */
const SETTLE_MS = 600;

/**
 * Whether what is on screen has been there long enough to be meant by a tap. `shown` names it; the
 * time starts anew whenever that changes. Not by the clock of the phone, which can be set.
 */
export function useSettled(shown: string): () => boolean {
  const since = useRef(0);
  useLayoutEffect(() => {
    since.current = performance.now();
  }, [shown]);
  return () => performance.now() - since.current >= SETTLE_MS;
}
