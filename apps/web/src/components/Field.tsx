import { useId, useState, type InputHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { ProblemIcon } from './icons';
import styles from './Field.module.css';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** What fits here, below the field. */
  hint?: string;
  /** What is wrong with what was entered; takes the place of the hint. */
  error?: string;
}

/** A labelled text field. A password can be shown while it is typed. */
export function Field({ label, hint, error, type = 'text', ...rest }: FieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  const note = error ?? hint;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.box}>
        <input
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          {...rest}
          id={id}
          type={isPassword && shown ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? `${id}-note` : undefined}
        />
        {isPassword && (
          <button
            type="button"
            className={styles.toggle}
            aria-label={shown ? t('common.hidePassword') : t('common.showPassword')}
            onClick={() => setShown(!shown)}
          >
            {shown ? t('common.hide') : t('common.show')}
          </button>
        )}
      </div>
      {note && (
        <p id={`${id}-note`} className={error ? styles.error : styles.hint}>
          {error && <ProblemIcon />}
          {note}
        </p>
      )}
    </div>
  );
}
