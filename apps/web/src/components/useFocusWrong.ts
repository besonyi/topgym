import { useEffect, useRef, useState, type RefObject } from 'react';

/** Call the function when something does not fit: once that is marked, the first such field gets the focus. */
export function useFocusWrong<Element extends HTMLElement>(): [RefObject<Element | null>, () => void] {
  const container = useRef<Element>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (asked > 0) container.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-wrong]')?.focus();
  }, [asked]);
  return [container, () => setAsked((count) => count + 1)];
}
