import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { Sheet } from '../../components/Sheet';
import { useFocusWrong } from '../../components/useFocusWrong';
import type { DraftWorkout } from './draft';
import { cleanName, nameProblem } from './names';
import styles from './ProgramEditor.module.css';

interface PlannedWorkoutSheetProps {
  planned: DraftWorkout;
  /** The last one cannot be removed. */
  isOnly: boolean;
  /** No room for a copy. */
  isFull: boolean;
  onChanged: () => void;
  onClose: () => void;
  onRename: (name: string) => void;
  /** With the name as it stands in the field. */
  onCopy: (name: string) => void;
  onRemove: () => void;
}

export function PlannedWorkoutSheet(props: PlannedWorkoutSheetProps) {
  const { planned, isOnly, isFull, onChanged, onClose, onRename, onCopy, onRemove } = props;
  const { t } = useTranslation();
  const [name, setName] = useState(planned.name);
  const [problem, setProblem] = useState<string>();
  const [form, focusWrong] = useFocusWrong<HTMLFormElement>();

  const go = (then: (name: string) => void) => {
    const wrong = nameProblem(name);
    setProblem(wrong);
    if (wrong) focusWrong();
    else then(name.trim());
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    go(onRename);
  };

  return (
    <Sheet
      title={t('editor.changeDayLabel', { name: planned.name })}
      onClose={onClose}
      dismissible={name === planned.name}
    >
      <form ref={form} noValidate className={styles.form} onSubmit={submit}>
        <Field
          label={t('editor.dayNameLabel')}
          value={name}
          autoCapitalize="sentences"
          autoComplete="off"
          enterKeyHint="done"
          error={problem}
          onChange={(event) => {
            setName(cleanName(event.target.value));
            setProblem(undefined);
            onChanged();
          }}
        />
        <Button type="submit" variant="primary">
          {t('block.done')}
        </Button>
        {isFull ? null : <Button onClick={() => go(onCopy)}>{t('editor.copyDay')}</Button>}
        {isOnly ? null : <Button onClick={onRemove}>{t('editor.removeDay')}</Button>}
        <Button onClick={onClose}>{t('common.cancel')}</Button>
      </form>
    </Sheet>
  );
}
