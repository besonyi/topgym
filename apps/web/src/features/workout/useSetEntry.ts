import type { ExerciseSummary, WorkoutBlockView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFocusWrong } from '../../components/useFocusWrong';
import { takesWeight } from '../programs/blockForm';
import type { Saving } from './personSets';
import { prefill } from './prefill';
import { isComplete, nextPosition, workingSets } from './progress';
import { useRest } from './restTimer';
import { readSetForm, setFormOf, type SetErrors, type SetForm } from './setForm';

// With the exercise: after a swap, the same place asks for something else.
const keyOf = ({ id, exerciseId }: WorkoutBlockView) => `${id} ${exerciseId}`;

/** The fields of the set in progress, for each exercise, and logging it. */
export function useSetEntry(workoutId: string, saving: Saving) {
  const { t } = useTranslation();
  const { start: startRest } = useRest();
  /** What was changed in the fields of an exercise and is not logged yet. */
  const [typed, setTyped] = useState<Record<string, SetForm>>({});
  const [errors, setErrors] = useState<SetErrors>({});
  /** The exercise that gets a set more than its target asks for. */
  const [extraId, setExtraId] = useState<string>();
  const [announcement, setAnnouncement] = useState('');
  const [content, focusWrong] = useFocusWrong<HTMLDivElement>();

  const formOf = (block: WorkoutBlockView, exercise: ExerciseSummary): SetForm => {
    const weightIsOptional = takesWeight(exercise) && exercise.measure !== 'weight_reps';
    return typed[keyOf(block)] ?? setFormOf(prefill(block, workingSets(block).length, { weightIsOptional }), exercise);
  };

  return {
    /** Around the fields, for the focus of one that is wrong. */
    content,
    errors,
    /** For screen readers. */
    announcement,
    formOf,
    change: (block: WorkoutBlockView, form: SetForm) => {
      setErrors({});
      setTyped({ ...typed, [keyOf(block)]: form });
    },
    isEntering: (block: WorkoutBlockView) => !isComplete(block) || extraId === block.id,
    addSet: (block: WorkoutBlockView) => setExtraId(block.id),
    /** Someone goes to another exercise. */
    leave: () => {
      setExtraId(undefined);
      setErrors({});
    },
    /** Logs the set as it is in the fields. True if that was the last one, and `next` comes up. */
    log: (block: WorkoutBlockView, exercise: ExerciseSummary, next?: { name: string }): boolean => {
      const form = formOf(block, exercise);
      const { values, errors: wrong } = readSetForm(form, exercise);
      if (!values) {
        setErrors(wrong);
        focusWrong();
        return false;
      }
      // Puts the keyboard away; a tap on a button does not do that on every phone.
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
      const { warmUp } = form;
      const set = { id: crypto.randomUUID(), position: nextPosition(block), ...values, warmUp };
      saving.save({ ...set, blockId: block.id, exerciseId: block.exerciseId });
      const { [keyOf(block)]: _logged, ...others } = typed;
      setTyped(others);
      setExtraId(undefined);
      const { nameEn: name } = exercise;
      if (warmUp) {
        setAnnouncement(t('workout.warmUpLogged', { name }));
        return false;
      }

      startRest(workoutId, block.restSeconds);
      const after: WorkoutBlockView = { ...block, sets: [...block.sets, { ...set, loggedAt: '' }] };
      // Someone who did a set more than asked chose this exercise, and goes on by themselves.
      const goesOn = next !== undefined && isComplete(after) && !isComplete(block);
      const logged = t('workout.logged', { name, number: workingSets(after).length });
      setAnnouncement(goesOn ? `${logged} ${t('workout.next', next)}` : logged);
      return goesOn;
    },
  };
}
