import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';

interface Drag {
  from: number;
  to: number;
  /** How far the finger has moved. */
  by: number;
  /** The height of what is dragged: how far the others make room. */
  height: number;
}

/**
 * Moves the entries of a list by a handle. The entries must be the direct children of `list`. While
 * dragging they are only drawn elsewhere; `onMove` is called once, when the finger lets go.
 */
export function useDragOrder(onMove: (from: number, to: number) => void) {
  const list = useRef<HTMLUListElement>(null);
  const start = useRef({ y: 0, scroll: 0, middles: [] as number[] });
  const [drag, setDrag] = useState<Drag | null>(null);

  const handle = (index: number) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !list.current) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      const boxes = [...list.current.children].map((entry) => entry.getBoundingClientRect());
      start.current = {
        y: event.clientY,
        scroll: window.scrollY,
        middles: boxes.map(({ top, height }) => top + height / 2),
      };
      setDrag({ from: index, to: index, by: 0, height: boxes[index].height });
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (!drag) return;
      const { y, scroll, middles } = start.current;
      const by = event.clientY - y + window.scrollY - scroll;
      const middle = middles[drag.from] + by;
      // Its place is after all others that are above it now.
      const to = middles.filter((other, at) => at !== drag.from && (at < drag.from ? other <= middle : other < middle)).length;
      setDrag({ ...drag, by, to });
    },
    onPointerUp: () => {
      if (drag && drag.to !== drag.from) onMove(drag.from, drag.to);
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
  });

  /** Where an entry is drawn while something is dragged. */
  const styleOf = (index: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    const { from, to, by, height } = drag;
    if (index === from) return { transform: `translateY(${by}px)`, zIndex: 1 };
    if (index > from && index <= to) return { transform: `translateY(${-height}px)` };
    if (index < from && index >= to) return { transform: `translateY(${height}px)` };
    return { transform: 'translateY(0)' };
  };

  return { list, handle, styleOf, dragged: drag?.from };
}
