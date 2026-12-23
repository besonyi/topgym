import type { ExerciseSummary, SetView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { useFocusWrong } from '../../components/useFocusWrong';
import type { SetValues } from './prefill';
import { SetFields } from './SetFields';
import { readSetForm, setFormOf, type SetErrors } from './setForm';
import { WarmUpToggle } from './WarmUpToggle';

interface SetSheetProps {
  /** `Set 2`, or `Warm-up`. */
  title: string;
  set: SetValues & Pick<SetView, 'warmUp'>;
  exercise: ExerciseSummary;
  onClose: () => void;
  onSave: (values: SetValues & Pick<SetView, 'warmUp'>) => void;
  onDelete: () => void;
}

/** One logged set, to correct, to mark as a warm-up, or to delete. */
export function SetSheet({ title, set, exercise, onClose, onSave, onDelete }: SetSheetProps) {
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
    <Sheet title={title} onClose={onClose}>
      <div ref={content}>
        <SetFields
          exercise={exercise}
          form={form}
          errors={errors}
          onChange={(changed) => {
            setErrors({});
            setForm(changed);
          }}
        />
      </div>
      <WarmUpToggle isOn={form.warmUp} onChange={(warmUp) => setForm({ ...form, warmUp })} />
      <Button variant="primary" onClick={save}>
        {t('set.save')}
      </Button>
      <Button onClick={onDelete}>{t('set.delete')}</Button>
    </Sheet>
  );
}
