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
} & ({ to: string; onClick?: never } | { to?: never; onClick: () => void });

/** One entry of a list that opens something: a screen with `to`, a sheet with `onClick`. */
export function Row({ title, detail, isCurrent, to, onClick }: RowProps) {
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
        <Link to={to} className={styles.row} aria-current={isCurrent || undefined}>
          {content}
        </Link>
      )}
    </li>
  );
}

export function Rows({ children }: { children: ReactNode }) {
  return <ul className={styles.rows}>{children}</ul>;
}
