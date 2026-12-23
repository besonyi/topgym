import type { ButtonHTMLAttributes, MouseEvent } from 'react';
import { Link, type LinkProps } from 'react-router';
import styles from './Button.module.css';

/** `primary` is the accent, for the one thing to do next: at most one on a screen. */
type Variant = 'primary' | 'secondary' | 'quiet';

const classOf = (variant: Variant, className = '') => `${styles.button} ${styles[variant]} ${className}`;

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /** Its request is on the way: it stays where it is, says so, and further taps do nothing. */
  busy?: boolean;
}

export function Button({ variant = 'secondary', busy = false, className, onClick, ...rest }: ButtonProps) {
  // Not `disabled`, which would take the focus away from someone using a keyboard.
  const click = (event: MouseEvent<HTMLButtonElement>) => (busy ? event.preventDefault() : onClick?.(event));
  return (
    <button
      type="button"
      {...rest}
      className={classOf(variant, className)}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={click}
    />
  );
}

interface ButtonLinkProps extends Omit<LinkProps, 'className'> {
  variant?: Variant;
  className?: string;
}

/** A link that looks like a button, for a main action that only opens another screen. */
export function ButtonLink({ variant = 'secondary', className, ...rest }: ButtonLinkProps) {
  return <Link {...rest} className={classOf(variant, className)} />;
}
