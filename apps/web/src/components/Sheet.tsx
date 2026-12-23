import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import styles from './Sheet.module.css';

interface SheetProps {
  title: string;
  onClose: () => void;
  /** False when closing by accident would lose something: then only its own buttons close it. */
  dismissible?: boolean;
  children: ReactNode;
}

/** A question or short form that rises from the bottom, within reach of the thumb. Open while rendered. */
export function Sheet({ title, onClose, dismissible = true, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    // Gives the focus back to what opened it.
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.sheet}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Also bubbles up from a file field, which is not about the sheet.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (dismissible) onClose();
      }}
      onClose={(event) => {
        // Chrome closes it on a second Escape or Back whatever `cancel` says.
        const element = event.currentTarget;
        if (element.open || !element.isConnected) return;
        if (dismissible) onClose();
        else element.showModal();
      }}
      onClick={(event) => {
        // The content fills the sheet, so a tap on the dialog itself was beside it.
        if (dismissible && event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.content}>
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
