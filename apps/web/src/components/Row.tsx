import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { OpenIcon } from './icons';
import styles from './Row.module.css';

type RowProps = {
  title: ReactNode;
  /** A second, quieter line. */
  detail?: ReactNode;
  /** The one of the list that is open already. */
  isCurrent?: boolean;
  /** For the screen it leads to, such as where that one goes back to. */
  state?: unknown;
} & ({ to: string; onClick?: never } | { to?: never; onClick: () => void });

/** One entry of a list that opens something: a screen with `to`, a sheet with `onClick`. */
export function Row({ title, detail, isCurrent, state, to, onClick }: RowProps) {
  const content = (
    <>
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        {detail && <span className={styles.detail}>{detail}</span>}
      </span>
      <OpenIcon />
    </>
  );
  return (
    <li>
      {to === undefined ? (
        <button type="button" className={styles.row} aria-current={isCurrent || undefined} onClick={onClick}>
          {content}
        </button>
      ) : (
        <Link to={to} state={state} className={styles.row} aria-current={isCurrent || undefined}>
          {content}
        </Link>
      )}
    </li>
  );
}

interface RowsProps {
  /** For screen readers, where no heading above says it. */
  label?: string;
  children: ReactNode;
}

export function Rows({ label, children }: RowsProps) {
  return (
    <ul className={styles.rows} aria-label={label}>
      {children}
    </ul>
  );
}
