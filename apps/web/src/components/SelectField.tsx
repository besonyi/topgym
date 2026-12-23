import { useId } from 'react';
import { MoreIcon } from './icons';
import field from './Field.module.css';
import styles from './SelectField.module.css';

interface SelectFieldProps {
  label: string;
  /** Null when none is chosen. */
  value: string | null;
  onChange: (value: string | null) => void;
  options: string[];
  /** The text for choosing none. */
  none: string;
}

/** A choice from a list, with the phone's own picker. */
export function SelectField({ label, value, onChange, options, none }: SelectFieldProps) {
  const id = useId();
  return (
    <div className={field.field}>
      <label htmlFor={id}>{label}</label>
      <div className={`${field.box} ${styles.box}`}>
        <select id={id} value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
          <option value="">{none}</option>
          {options.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
        <MoreIcon />
      </div>
    </div>
  );
}
