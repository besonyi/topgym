import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ExerciseSummary, WorkoutBlockView } from '@topgym/shared';
import { ASSISTED_DIP, doneSet, DUMBBELL_ROW, EXERCISES, PULL_UP, reps, workoutBlock } from '../../test/fixtures';
import { SetEntry } from './SetEntry';
import type { SetErrors } from './setForm';

const [BENCH, PLANK] = EXERCISES;
const FORM = { weight: '60', count: '8', warmUp: false };

function open(exercise: ExerciseSummary, block: WorkoutBlockView, errors: SetErrors = {}) {
  const onChange = vi.fn();
  render(<SetEntry block={block} exercise={exercise} form={FORM} errors={errors} onChange={onChange} />);
  return { onChange, user: userEvent.setup() };
}

it('says which set it is, what it should be and what it was last time', () => {
  open(
    BENCH,
    workoutBlock(BENCH.id, reps(3, 8, 12, 60_000), {
      // The warm-up is not one of the three.
      sets: [doneSet('warm', 12, 20_000, { warmUp: true }), doneSet('one', 10, 60_000, { position: 1 })],
      lastSets: [doneSet('last-1', 10, 57_500), doneSet('last-2', 9, 57_500, { position: 1 })],
    }),
  );
  expect(screen.getByText('Set 2 of 3')).toBeVisible();
  expect(screen.getByText('60 kg × 8–12')).toBeVisible();
  expect(screen.getByText('57.5 kg × 9')).toBeVisible();
});

it('numbers a set more than the target asks for without a total', () => {
  open(BENCH, workoutBlock(BENCH.id, reps(1, 8, 12, 60_000), { sets: [doneSet('one', 10, 60_000)] }));
  expect(screen.getByText('Set 2')).toBeVisible();
});

it('changes a value with one tap', async () => {
  const { onChange, user } = open(BENCH, workoutBlock(BENCH.id, null));
  await user.click(screen.getByRole('button', { name: 'More: Weight, kg' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...FORM, weight: '62.5' });
  await user.click(screen.getByRole('button', { name: 'Less: Reps' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...FORM, count: '7' });
});

it.each([
  ['the step of its own target', { target: reps(3, 8, 12, 60_000), stepG: 5000 }, '65'],
  ['the usual step when its target goes up by reps only', { target: reps(3, 8, 12, 60_000), stepG: 0 }, '62.5'],
  ['the usual step without a target', { target: null, stepG: null }, '62.5'],
])('changes the weight by %s', async (_step, { target, stepG }, weight) => {
  const { onChange, user } = open(BENCH, workoutBlock(BENCH.id, target, { stepG }));
  await user.click(screen.getByRole('button', { name: 'More: Weight, kg' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...FORM, weight });
});

it('has a weight only where the exercise takes one', () => {
  open(PLANK, workoutBlock(PLANK.id, null));
  expect(screen.getByLabelText('Seconds')).toBeVisible();
  expect(screen.queryByLabelText(/kg/)).toBeNull();
});

it('names the weight for what it is', () => {
  open(PULL_UP, workoutBlock(PULL_UP.id, null));
  expect(screen.getByLabelText('Added weight, kg')).toBeVisible();
});

it('says that the weight of an assisted machine is its help', () => {
  open(ASSISTED_DIP, workoutBlock(ASSISTED_DIP.id, null));
  expect(screen.getByLabelText('Help, kg')).toHaveAccessibleDescription(
    'How much the machine helps you: less is harder.',
  );
});

it('explains the weight only to someone who has not entered one yet', () => {
  open(DUMBBELL_ROW, workoutBlock(DUMBBELL_ROW.id, null));
  expect(screen.getByLabelText('Weight, kg')).toHaveAccessibleDescription(/dumbbell/i);
});

it('shows what is wrong at its field', () => {
  open(BENCH, workoutBlock(BENCH.id, null), { weight: 'Enter the weight first.' });
  expect(screen.getByLabelText('Weight, kg')).toBeInvalid();
  expect(screen.getByLabelText('Weight, kg')).toHaveAccessibleDescription(/Enter the weight first\./);
});
