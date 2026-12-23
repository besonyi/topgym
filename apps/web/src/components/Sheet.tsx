import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import styles from './Sheet.module.css';

interface SheetProps {
  title: string;
  onClose: () => void;
  /** False when closing by accident would lose something: then only its own buttons close it. */
  dismissible?: boolean;
  /** As high as the screen allows, whatever is in it: for a list that gets shorter while someone types. */
  tall?: boolean;
  /** Its buttons, if the rest can be long: they stay in sight at the bottom. */
  footer?: ReactNode;
  children: ReactNode;
}

/** A question or short form that rises from the bottom, within reach of the thumb. Open while rendered. */
export function Sheet({ title, onClose, dismissible = true, tall = false, footer, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  /** Whether the press that is ending began beside the content. */
  const pressedBeside = useRef(false);

  useLayoutEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    // Gives the focus back to what opened it.
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={`${styles.sheet} ${tall ? styles.tall : ''}`}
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
      onPointerDown={(event) => {
        pressedBeside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // The content fills the sheet, so what lands on the dialog itself was beside it. A press
        // that began inside, such as selecting text, ends as a click here, too.
        if (dismissible && pressedBeside.current && event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.content}>
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
      {footer && <div className={styles.footer}>{footer}</div>}
    </dialog>
  );
}
