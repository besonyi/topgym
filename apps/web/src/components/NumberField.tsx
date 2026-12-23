import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { stepped, type Steps } from '../numbers';
import { MinusIcon, PlusIcon, ProblemIcon } from './icons';
import field from './Field.module.css';
import styles from './NumberField.module.css';

interface NumberFieldProps extends Steps {
  label: string;
  /** What is typed; it stays as it is, right or wrong. `parseNumber` and `parseGrams` read it. */
  value: string;
  onChange: (text: string) => void;
  /** For numbers that can have a part after the comma: the keyboard then has one. */
  decimal?: boolean;
  hint?: string;
  error?: string;
}

/** A number to type, or to change with a thumb. */
export function NumberField({ label, value, onChange, decimal, hint, error, ...steps }: NumberFieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const note = error ?? hint;
  const change = (direction: 1 | -1) => onChange(stepped(value, direction, steps));
  return (
    <div className={field.field}>
      <label htmlFor={id}>{label}</label>
      <div className={`${field.box} ${styles.box}`}>
        <button type="button" aria-label={t('common.less', { label })} onClick={() => change(-1)}>
          <MinusIcon />
        </button>
        <input
          id={id}
          className="figure"
          value={value}
          inputMode={decimal ? 'decimal' : 'numeric'}
          autoComplete="off"
          enterKeyHint="done"
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? `${id}-note` : undefined}
          onChange={(event) => onChange(event.target.value)}
          onFocus={(event) => event.target.select()}
        />
        <button type="button" aria-label={t('common.more', { label })} onClick={() => change(1)}>
          <PlusIcon />
        </button>
      </div>
      {note && (
        <p id={`${id}-note`} className={error ? field.error : field.hint}>
          {error && <ProblemIcon />}
          {note}
        </p>
      )}
    </div>
  );
}
