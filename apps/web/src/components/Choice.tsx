import { useId } from 'react';
import styles from './Choice.module.css';

interface ChoiceProps<Value extends string> {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
  options: { value: Value; label: string; text: string }[];
}

/** A few options of which one holds, each with a line on what it means. */
export function Choice<Value extends string>({ label, value, onChange, options }: ChoiceProps<Value>) {
  const id = useId();
  return (
    <fieldset className={styles.choice}>
      <legend>{label}</legend>
      {options.map((option) => (
        <label key={option.value} className={styles.option}>
          <input
            type="radio"
            name={id}
            checked={option.value === value}
            aria-labelledby={`${id}-${option.value}`}
            aria-describedby={`${id}-${option.value}-text`}
            onChange={() => onChange(option.value)}
          />
          <span id={`${id}-${option.value}`} className={styles.label}>
            {option.label}
          </span>
          <span id={`${id}-${option.value}-text`} className={styles.text}>
            {option.text}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
