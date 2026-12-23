import type { ExerciseSummary, SetView } from '@topgym/shared';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { useFocusWrong } from '../../components/useFocusWrong';
import type { SetValues } from './prefill';
import { SetFields } from './SetFields';
import { readSetForm, setFormOf, type SetErrors } from './setForm';
import styles from './SetSheet.module.css';
import { WarmUpToggle } from './WarmUpToggle';

interface SetSheetProps {
  /** `Set 2`, or `Warm-up`. */
  title: string;
  set: SetValues & Pick<SetView, 'warmUp'>;
  exercise: ExerciseSummary;
  /** The weight step of its target, if it has one. */
  stepG?: number | null;
  onClose: () => void;
  onSave: (values: SetValues & Pick<SetView, 'warmUp'>) => void;
  /** Not for a set that is only being added. */
  onDelete?: () => void;
  /** What saving or deleting it can lead to. */
  note?: string;
  /** Why it could not be saved, for one that is saved while the sheet is open. */
  problem?: ReactNode;
  /** It is being saved or deleted; until that is done the sheet stays. */
  busy?: boolean;
}

/** One logged set, to correct, to mark as a warm-up, or to delete. */
export function SetSheet(props: SetSheetProps) {
  const { title, set, exercise, stepG, onClose, onSave, onDelete, note, problem, busy } = props;
  const { t } = useTranslation();
  const [form, setForm] = useState(() => setFormOf(set, exercise, set.warmUp));
  const [errors, setErrors] = useState<SetErrors>({});
  const [content, focusWrong] = useFocusWrong<HTMLDivElement>();
  const save = () => {
    const read = readSetForm(form, exercise);
    if (read.values) return onSave({ ...read.values, warmUp: form.warmUp });
    setErrors(read.errors);
    focusWrong();
  };
  return (
    <Sheet title={title} onClose={onClose} dismissible={!busy}>
      {note && <p className="quiet">{note}</p>}
      {/* What is being saved stays as it is until there is an answer. */}
      <div ref={content} className={styles.entry} inert={busy}>
        <SetFields
          exercise={exercise}
          stepG={stepG}
          form={form}
          errors={errors}
          onChange={(changed) => {
            setErrors({});
            setForm(changed);
          }}
        />
        <WarmUpToggle isOn={form.warmUp} onChange={(warmUp) => setForm({ ...form, warmUp })} />
      </div>
      {problem}
      <Button variant="primary" busy={busy} onClick={save}>
        {t('set.save')}
      </Button>
      {onDelete && (
        <Button busy={busy} onClick={onDelete}>
          {t('set.delete')}
        </Button>
      )}
    </Sheet>
  );
}
