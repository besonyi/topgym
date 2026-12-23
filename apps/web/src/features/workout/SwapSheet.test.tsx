import { screen, within } from '@testing-library/react';
import type { WorkoutBlockView } from '@topgym/shared';
import { failure, fakeApi } from '../../test/fakeApi';
import { fakeWorkout } from '../../test/fakeWorkout';
import { doneSet, DUMBBELL_ROW, EXERCISES, person, program, reps, workout, workoutBlock } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const SWAP = 'POST /api/workouts/workout-1/blocks/*/swap';
const sheet = () => within(screen.getByRole('dialog'));

/** Opens the sheet for the bench press, and picks the row when it can be. */
async function open(
  block: Partial<WorkoutBlockView> = {},
  more = {},
  { pick = true, programId = 'program-1' as string | null } = {},
) {
  const server = fakeWorkout(
    workout({ programId, blocks: [workoutBlock('barbell-bench-press', reps(3, 8, 12, 60_000), block)] }),
  );
  const api = fakeApi({
    'GET /api/me': person(),
    'GET /api/programs': { programs: [program()] },
    'GET /api/exercises': { exercises: [...EXERCISES, DUMBBELL_ROW] },
    ...server.routes,
    ...more,
  });
  const { user } = renderApp('/workout');
  await user.click(await screen.findByRole('button', { name: 'Change Barbell Bench Press' }));
  await user.click(sheet().getByRole('button', { name: 'Swap exercise' }));
  if (pick) await user.click(await sheet().findByRole('button', { name: /^Dumbbell Row/ }));
  return { api, user };
}
const swaps = (api: ReturnType<typeof fakeApi>) =>
  api.calls.filter(({ route }) => route.endsWith('/swap')).map(({ body }) => body);

it('swaps only for today, unless asked otherwise', async () => {
  const { api, user } = await open();
  expect(sheet().getByRole('radio', { name: 'Only today' })).toBeChecked();
  await user.click(sheet().getByRole('button', { name: 'Swap' }));
  expect(await screen.findByRole('heading', { level: 2, name: 'Dumbbell Row' })).toBeVisible();
  expect(swaps(api)).toEqual([{ exerciseId: 'dumbbell-row', permanent: false }]);
});

it('swaps in the program, too, when that is chosen', async () => {
  const { api, user } = await open();
  await user.click(sheet().getByRole('radio', { name: 'Also in the program' }));
  await user.click(sheet().getByRole('button', { name: 'Swap' }));
  await screen.findByRole('heading', { level: 2, name: 'Dumbbell Row' });
  expect(swaps(api)).toEqual([{ exerciseId: 'dumbbell-row', permanent: true }]);
});

it.each([
  ['an exercise added today', { target: null }, 'program-1'],
  ['a one-off workout', { target: null }, null],
])('does not offer the program for %s', async (_case, block, programId) => {
  await open(block, {}, { programId });
  expect(sheet().queryByRole('radio')).toBeNull();
  expect(sheet().getByRole('button', { name: 'Swap' })).toBeEnabled();
});

it('offers the program again for one that was swapped before', async () => {
  await open({ target: null, swapped: true });
  expect(sheet().getByRole('radio', { name: 'Also in the program' })).toBeVisible();
});

it.each([
  ['measure_mismatch', 400, /measured in another way/],
  ['duplicate_block', 400, /already has this exercise/],
  ['program_changed', 409, /program has changed/],
] as const)('explains %s, and lets another be chosen', async (code, status, text) => {
  const { user } = await open({}, { [SWAP]: failure(status, code) });
  await user.click(sheet().getByRole('radio', { name: 'Also in the program' }));
  await user.click(sheet().getByRole('button', { name: 'Swap' }));
  expect(await sheet().findByRole('alert')).toHaveTextContent(text);
  await user.click(sheet().getByRole('button', { name: 'Choose another' }));
  expect(sheet().getByLabelText('Search')).toBeVisible();
  expect(sheet().queryByRole('alert')).toBeNull();
});

it('offers to add an exercise instead when there are sets', async () => {
  await open({ sets: [doneSet('one', 10, 60_000)] }, {}, { pick: false });
  expect(sheet().getByText(/already has sets/)).toBeVisible();
  expect(sheet().getByRole('button', { name: 'Add another exercise' })).toBeVisible();
});
