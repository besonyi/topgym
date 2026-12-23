import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { NewProgramInput, PlannedBlockView, ProgramUpdate, ProgramView } from '@topgym/shared';
import { queryKeys } from '../../api';
import { failure, fakeApi, lateAnswer, NO_CONTENT, OFFLINE, SIGNED_OUT } from '../../test/fakeApi';
import {
  ASSISTED_DIP,
  DUMBBELL_ROW,
  EXERCISES,
  exercise,
  person,
  plannedBlock,
  plannedWorkout,
  program,
  PULL_UP,
  reps,
} from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';

const PUSH_UP = exercise('push-up', 'Push-Up', { measure: 'bodyweight_reps' });

/** Two days that share the bench target, at 60 kg; Pull has a row as well. */
const shared = (more: Partial<ProgramView> = {}) => {
  const bench = plannedBlock('barbell-bench-press', reps(3, 8, 12, 60_000));
  const row = { ...plannedBlock('dumbbell-row', reps(3, 10, 12, 22_000)), stepG: 1000 };
  return program({
    plannedWorkouts: [
      plannedWorkout('push', 'Push', [{ ...bench, id: 'bench-push' }]),
      plannedWorkout('pull', 'Pull', [{ ...bench, id: 'bench-pull' }, row]),
    ],
    version: 4,
    ...more,
  });
};

/** What the API makes of a new program. */
const asCreated = ({ plannedWorkouts, ...input }: NewProgramInput, more: Partial<ProgramView> = {}): ProgramView => ({
  ...input,
  version: 1,
  status: 'inactive',
  week: 1,
  nextPlannedWorkoutId: null,
  plannedWorkouts: plannedWorkouts.map((planned, day) => ({
    ...planned,
    id: `day-${day}`,
    blocks: planned.blocks.map((block, at) => ({ ...block, id: `${day}-${at}`, targetId: block.exerciseId, missCount: 0 })),
  })),
  ...more,
});

function open(path: string, more: Record<string, unknown> = {}) {
  const programs = [shared()];
  const api = fakeApi({
    'GET /api/me': person(),
    'GET /api/programs': { programs },
    'GET /api/programs/program-1': shared(),
    'GET /api/workouts/current': null,
    'GET /api/exercises': { exercises: [...EXERCISES, DUMBBELL_ROW, PULL_UP, PUSH_UP, ASSISTED_DIP] },
    'POST /api/programs': (body: unknown) => {
      const created = asCreated(body as NewProgramInput);
      programs.push(created);
      return created;
    },
    ...more,
  });
  return { api, ...renderApp(path) };
}
type User = ReturnType<typeof renderApp>['user'];

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByLabelText(name);
async function type(user: User, name: string, text: string) {
  await user.clear(field(name));
  if (text) await user.type(field(name), text);
}
async function pick(user: User, name: string, day = 'Day A') {
  await user.click(await screen.findByRole('button', { name: `Add exercise to ${day}` }));
  await user.click(await within(sheet()).findByRole('button', { name: new RegExp(`^${name}`) }));
}
const done = (user: User) => user.click(button('Done'));
const save = (user: User) => user.click(button('Save program'));
const sheet = () => screen.getByRole('dialog');
/** The bench of a planned workout of the saved program. */
const openBench = async (user: User, day: 'Push' | 'Pull') => {
  const section = await screen.findByRole('region', { name: day });
  await user.click(within(section).getByRole('button', { name: /Barbell Bench Press/ }));
};
const lastPut = (api: ReturnType<typeof fakeApi>) => api.lastBody('PUT /api/programs/program-1') as ProgramUpdate;

describe('a new program', () => {
  it('gets the usual target for a picked exercise, and is saved with an id of its own', async () => {
    const { api, user, path } = open('/programs/new');
    await user.type(await screen.findByLabelText('Program name'), 'Winter strength');
    expect(field('Weeks')).toHaveValue('8');
    await pick(user, 'Dumbbell Row');

    expect(within(sheet()).getByRole('heading', { name: 'Dumbbell Row' })).toBeVisible();
    for (const [name, value] of Object.entries({
      Sets: '3', 'Reps from': '8', 'Reps to': '12', 'Rest, seconds': '90', 'Goes up by, kg': '1', 'Weight, kg': '',
    })) {
      expect(field(name)).toHaveValue(value);
    }
    expect(screen.getByRole('radio', { name: 'Add reps, then weight' })).toBeChecked();
    expect(screen.getByText('Do 12 reps in all 3 sets: next time 1 kg more, from 8 reps again.')).toBeVisible();
    await done(user);
    expect(screen.getByRole('button', { name: /Dumbbell Row/ })).toHaveTextContent('3 × 8–12');

    await save(user);
    await waitFor(() => expect(path()).toBe('/programs'));
    expect(api.lastBody('POST /api/programs')).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: 'Winter strength',
      weeks: 8,
      plannedWorkouts: [
        {
          name: 'Day A',
          blocks: [
            {
              exerciseId: 'dumbbell-row',
              restSeconds: 90,
              rule: 'reps_then_weight',
              stepG: 1000,
              values: { kind: 'reps', sets: 3, repsLow: 8, repsHigh: 12, weightG: null },
            },
          ],
        },
      ],
    });
    expect(await screen.findByText(/^Winter strength is saved. Activate it/)).toBeVisible();
  });

  it('names its planned workouts one after the other', async () => {
    const { user } = open('/programs/new');
    await user.click(await screen.findByRole('button', { name: 'Add workout' }));
    await user.click(button('Change Day A'));
    await user.click(button('Copy this workout'));
    const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual(['Day A', 'Day C', 'Day B']);
  });

  it('is sent again with the same id, and once with what was changed since', async () => {
    const { api, user, path } = open('/programs/new', { 'POST /api/programs': OFFLINE });
    await user.type(await screen.findByLabelText('Program name'), 'Winter');
    await pick(user, 'Pull-Up');
    await done(user);
    await save(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    const first = api.lastBody('POST /api/programs') as NewProgramInput;

    // It had arrived all the same.
    const existing = asCreated(first);
    api.set({
      'POST /api/programs': existing,
      [`PUT /api/programs/${first.id}`]: (body: unknown) => ({ ...existing, ...(body as ProgramUpdate), version: 2 }),
    });
    await user.type(field('Program name'), ' strength');
    await save(user);
    await waitFor(() => expect(path()).toBe('/programs'));
    expect((api.lastBody('POST /api/programs') as NewProgramInput).id).toBe(first.id);
    expect(api.lastBody(`PUT /api/programs/${first.id}`)).toMatchObject({ name: 'Winter strength', version: 1 });
  });

  it('says next to each field what does not fit, and sends nothing', async () => {
    const { api, user } = open('/programs/new');
    await screen.findByLabelText('Program name');
    await type(user, 'Weeks', '60');
    await save(user);
    expect(field('Program name')).toHaveAccessibleDescription('Enter a name.');
    expect(field('Program name')).toHaveFocus();
    expect(field('Weeks')).toHaveAccessibleDescription('Enter a whole number from 1 to 52.');
    expect(screen.getByText('Add at least one exercise, or remove this workout.')).toBeVisible();
    await type(user, 'Program name', 'x'.repeat(61));
    expect(field('Program name')).toHaveAccessibleDescription('Use at most 60 characters.');
    await type(user, 'Program name', 'Winter');
    await type(user, 'Weeks', '6');
    expect(screen.queryByText('Enter a name.')).not.toBeInTheDocument();
    await save(user);
    expect(button('Add exercise to Day A')).toHaveFocus();
    expect(api.count('POST /api/programs')).toBe(0);
  });
});

describe('a block', () => {
  it('checks its fields before it is taken', async () => {
    const { user } = open('/programs/new');
    await pick(user, 'Barbell Bench Press');
    await type(user, 'Sets', '21');
    await type(user, 'Weight, kg', '62,5');
    await done(user);
    expect(field('Sets')).toHaveAccessibleDescription('Enter a whole number from 1 to 20.');
    // Each rule still says what it means, with the last numbers that made sense: 2 sets, before the 1.
    expect(screen.getByText('Do 12 reps in all 2 sets: next time 2.5 kg more, from 8 reps again.')).toBeVisible();
    expect(screen.getByText('Do 8 reps in all 2 sets: next time 2.5 kg more.')).toBeVisible();
    expect(field('Sets')).toHaveFocus();
    await user.click(button('Less: Sets'));
    expect(field('Sets')).toHaveValue('20');
    await user.click(button('More: Weight, kg'));
    await done(user);
    expect(button(/Barbell Bench Press/)).toHaveTextContent('20 × 8–12, 65 kg');
  });

  it('can go up by reps only where weight can be added', async () => {
    const { api, user } = open('/programs/new');
    await user.type(await screen.findByLabelText('Program name'), 'Bars');
    await pick(user, 'Pull-Up');
    expect(field('Added weight, kg')).toHaveAccessibleDescription('Leave it empty for no added weight.');
    await user.click(screen.getByRole('radio', { name: 'Reps only' }));
    expect(screen.queryByLabelText('Goes up by, kg')).not.toBeInTheDocument();
    expect(screen.getByText('Do 12 reps in all 3 sets: next time 9–13 reps.')).toBeVisible();
    await done(user);
    await save(user);
    await screen.findByRole('status');
    const sent = api.lastBody('POST /api/programs') as NewProgramInput;
    expect(sent.plannedWorkouts[0].blocks[0]).toMatchObject({ stepG: 0, rule: 'reps_then_weight' });
  });

  it('has fields for a weight only where the exercise takes one', async () => {
    const { user } = open('/programs/new');
    await pick(user, 'Push-Up');
    expect(screen.queryByLabelText(/kg/)).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByText('Do 12 reps in all 3 sets: next time 9–13 reps.')).toBeVisible();
    await done(user);

    await pick(user, 'Plank');
    expect(field('Seconds')).toHaveValue('30');
    expect(screen.queryByLabelText(/kg/)).not.toBeInTheDocument();
    expect(screen.getByText('Hold 30 s in all 3 sets: next time 35 s.')).toBeVisible();
    await user.click(button('More: Seconds'));
    expect(field('Seconds')).toHaveValue('35');
    await done(user);

    await pick(user, 'Assisted Dip Machine');
    expect(field('Help, kg')).toHaveAccessibleDescription(/less is harder/);
    expect(field('Goes down by, kg')).toHaveValue('2.5');
  });

  it('has a step that minus takes down to half a kilogram, and not to nothing', async () => {
    const { user } = open('/programs/new');
    await pick(user, 'Dumbbell Row');
    await user.click(button('Less: Goes up by, kg'));
    expect(field('Goes up by, kg')).toHaveValue('0.5');
    await user.click(button('Less: Goes up by, kg'));
    expect(field('Goes up by, kg')).toHaveValue('0.5');
  });

  it('takes a number past its limit again that the saved program has', async () => {
    const bench = plannedBlock('barbell-bench-press', reps(3, 98, 103, 60_000));
    const { user } = open('/programs/program-1', {
      'GET /api/programs/program-1': shared({ plannedWorkouts: [plannedWorkout('push', 'Push', [bench])] }),
    });
    await openBench(user, 'Push');
    await type(user, 'Reps to', '100');
    await done(user);
    await openBench(user, 'Push');
    await type(user, 'Reps to', '103');
    await done(user);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button(/Barbell Bench Press/)).toHaveTextContent('3 × 98–103');
  });

  it('has one number of reps when weight is added every time', async () => {
    const { user } = open('/programs/new');
    await pick(user, 'Barbell Bench Press');
    await user.click(screen.getByRole('radio', { name: 'Add weight every time' }));
    await type(user, 'Reps', '5');
    expect(screen.getByText('Do 5 reps in all 3 sets: next time 2.5 kg more.')).toBeVisible();
    await done(user);
    expect(button(/Barbell Bench Press/)).toHaveTextContent('3 × 5');
  });

  it('cannot be there twice with the same target', async () => {
    const { user } = open('/programs/new');
    await pick(user, 'Plank');
    await done(user);
    await pick(user, 'Plank');
    const text = 'Day A already has this exercise with the same sets, reps and rule. Change one of these.';
    expect(screen.getByText(text)).toBeVisible();
    await done(user);
    expect(screen.getByText(text)).toHaveFocus();
    await user.click(button('More: Seconds'));
    expect(screen.queryByText(text)).not.toBeInTheDocument();
    await done(user);
    expect(screen.getAllByRole('button', { name: /^Plank/ })).toHaveLength(2);
  });
});

describe('a shared target', () => {
  const saved = (body: unknown) => ({ ...shared(), ...(body as ProgramUpdate), version: 5 });

  it('is named, and a new step or weight reaches every block on it', async () => {
    const { api, user } = open('/programs/program-1', { 'PUT /api/programs/program-1': saved });
    const push = await screen.findByRole('region', { name: 'Push' });
    expect(push).toHaveTextContent('Target shared with Pull');
    await openBench(user, 'Push');
    expect(sheet()).toHaveTextContent('Shares its target with Pull. A new weight or step changes there, too.');
    await type(user, 'Goes up by, kg', '5');
    await user.click(button('More: Weight, kg'));
    await done(user);
    expect(screen.getAllByText(/3 × 8–12, 65 kg/)).toHaveLength(2);
    await save(user);
    await screen.findByRole('status');
    const { version, plannedWorkouts } = lastPut(api);
    expect(version).toBe(4);
    for (const { blocks } of plannedWorkouts) {
      expect(blocks[0]).toMatchObject({ stepG: 5000, values: { weightG: 65_000 } });
    }
  });

  it('ends when sets, reps or the rule become others, and says so', async () => {
    const { api, user } = open('/programs/program-1', { 'PUT /api/programs/program-1': saved });
    await openBench(user, 'Pull');
    await user.click(button('More: Sets'));
    expect(sheet()).toHaveTextContent('Gets its own target now. The one it shared stays 3 × 8–12, 60 kg in Push.');
    await user.click(button('Less: Weight, kg'));
    await done(user);
    expect(screen.queryByText(/Target shared/)).not.toBeInTheDocument();
    await save(user);
    await screen.findByRole('status');
    const weights = lastPut(api).plannedWorkouts.map(({ blocks }) => blocks[0].values.weightG);
    expect(weights).toEqual([60_000, 57_500]);
  });

  it('shows its weight and step at once in a block that joins it', async () => {
    const { user } = open('/programs/program-1');
    // Added: the usual target is the one that is there.
    await user.click(await screen.findByRole('button', { name: 'Add workout' }));
    await pick(user, 'Barbell Bench Press', 'Day A');
    expect(field('Weight, kg')).toHaveValue('60');
    expect(sheet()).toHaveTextContent('Shares its target with Push and Pull.');
    // Changed: away from it with another weight, and back.
    await user.click(button('More: Reps to'));
    expect(sheet()).toHaveTextContent('Has its own target.');
    await type(user, 'Weight, kg', '40');
    await type(user, 'Goes up by, kg', '1');
    await user.click(button('Less: Reps to'));
    expect(field('Weight, kg')).toHaveValue('60');
    expect(field('Goes up by, kg')).toHaveValue('2.5');
    // A change there is one of the target.
    await user.click(button('Less: Weight, kg'));
    await done(user);
    expect(screen.getAllByText(/3 × 8–12, 57.5 kg/)).toHaveLength(3);
  });
});

describe('a rule that makes a block join another target', () => {
  /** The same exercise in both, by another rule and with another weight and step. */
  const apart = (push: Partial<PlannedBlockView>, pull: Partial<PlannedBlockView>) => {
    const bench = plannedBlock('barbell-bench-press', reps(3, 8, 12, 60_000));
    return shared({
      plannedWorkouts: [
        plannedWorkout('push', 'Push', [{ ...bench, id: 'bench-push', targetId: 'target-push', ...push }]),
        plannedWorkout('pull', 'Pull', [{ ...bench, id: 'bench-pull', targetId: 'target-pull', ...pull }]),
      ],
    });
  };
  const everyTime = (weightG: number, stepG: number) =>
    ({ rule: 'weight_every_time', stepG, values: reps(3, 8, 8, weightG) }) as const;
  const start = (saved: ProgramView) =>
    open('/programs/program-1', { 'GET /api/programs/program-1': saved, 'PUT /api/programs/program-1': saved });
  const choose = (user: User, name: string) => user.click(screen.getByRole('radio', { name }));
  const sent = (api: ReturnType<typeof fakeApi>) =>
    lastPut(api).plannedWorkouts.map(({ blocks: [{ rule, stepG, values }] }) => [rule, stepG, values.weightG]);

  it('takes its weight and its step', async () => {
    const { api, user } = start(apart({}, everyTime(80_000, 5000)));
    await openBench(user, 'Push');
    await choose(user, 'Add weight every time');
    expect(sheet()).toHaveTextContent('Shares its target with Pull.');
    expect(field('Weight, kg')).toHaveValue('80');
    expect(field('Goes up by, kg')).toHaveValue('5');
    await done(user);
    await save(user);
    await screen.findByRole('status');
    expect(sent(api)).toEqual([
      ['weight_every_time', 5000, 80_000],
      ['weight_every_time', 5000, 80_000],
    ]);
  });

  it('does so in the other direction, too', async () => {
    const { api, user } = start(apart({ values: reps(3, 8, 8, 60_000) }, everyTime(80_000, 5000)));
    await openBench(user, 'Pull');
    await choose(user, 'Add reps, then weight');
    expect(sheet()).toHaveTextContent('Shares its target with Push.');
    expect(field('Weight, kg')).toHaveValue('60');
    expect(field('Goes up by, kg')).toHaveValue('2.5');
    await done(user);
    await save(user);
    await screen.findByRole('status');
    expect(sent(api)).toEqual([
      ['reps_then_weight', 2500, 60_000],
      ['reps_then_weight', 2500, 60_000],
    ]);
  });

  it('gives the block its own weight and step back when the rule is changed back', async () => {
    const { user } = start(apart({}, everyTime(80_000, 5000)));
    await openBench(user, 'Push');
    // Each rule says what choosing it would give, with the step of the target it leads to.
    const lines = ['Do 12 reps in all 3 sets: next time 2.5 kg more, from 8 reps again.', 'Do 8 reps in all 3 sets: next time 5 kg more.'];
    for (const line of lines) expect(screen.getByText(line)).toBeVisible();
    await choose(user, 'Add weight every time');
    for (const line of lines) expect(screen.getByText(line)).toBeVisible();
    await choose(user, 'Add reps, then weight');
    expect(field('Weight, kg')).toHaveValue('60');
    expect(field('Goes up by, kg')).toHaveValue('2.5');
  });

  it('keeps "Reps only" and leaving it as chosen, with the weight of the target', async () => {
    const pullUp = { exerciseId: 'pull-up' };
    const saved = apart(
      { ...pullUp, rule: 'weight_every_time', stepG: 1000, values: reps(3, 8, 8, 5000) },
      { ...pullUp, stepG: 2500, values: reps(3, 8, 8, 10_000) },
    );
    const { api, user } = start(saved);
    await user.click(within(await screen.findByRole('region', { name: 'Push' })).getByRole('button', { name: /Pull-Up/ }));
    await choose(user, 'Reps only');
    expect(sheet()).toHaveTextContent('Shares its target with Pull.');
    expect(screen.getByRole('radio', { name: 'Reps only' })).toBeChecked();
    expect(field('Added weight, kg')).toHaveValue('10');
    await choose(user, 'Add reps, then weight');
    expect(field('Goes up by, kg')).toHaveValue('2.5');
    await choose(user, 'Reps only');
    await done(user);
    await save(user);
    await screen.findByRole('status');
    expect(sent(api)).toEqual([
      ['reps_then_weight', 0, 10_000],
      ['reps_then_weight', 0, 10_000],
    ]);
  });

  it('gives the block its own typed weight and step back after "Reps only" joined another target', async () => {
    const pullUp = { exerciseId: 'pull-up' };
    const { user } = start(
      apart(
        { ...pullUp, rule: 'weight_every_time', stepG: 1000, values: reps(3, 8, 8, 5000) },
        { ...pullUp, stepG: 2500, values: reps(3, 8, 8, 10_000) },
      ),
    );
    await user.click(within(await screen.findByRole('region', { name: 'Push' })).getByRole('button', { name: /Pull-Up/ }));
    await type(user, 'Added weight, kg', '6');
    await type(user, 'Goes up by, kg', '1.5');
    const hasItsOwn = () => {
      expect(field('Added weight, kg')).toHaveValue('6');
      expect(field('Goes up by, kg')).toHaveValue('1.5');
    };
    await choose(user, 'Reps only');
    expect(field('Added weight, kg')).toHaveValue('10');
    await choose(user, 'Add weight every time');
    hasItsOwn();

    // Over the other rule on that target, and with a weight typed for it.
    await choose(user, 'Add reps, then weight');
    await choose(user, 'Reps only');
    await type(user, 'Added weight, kg', '12');
    await choose(user, 'Add weight every time');
    hasItsOwn();
  });
});

describe('changing a program', () => {
  it('renames, copies, removes and reorders with buttons', async () => {
    const { api, user } = open('/programs/program-1', { 'PUT /api/programs/program-1': shared({ version: 5 }) });
    await user.click(await screen.findByRole('button', { name: 'Change Push' }));
    await type(user, 'Workout name', '');
    await done(user);
    expect(field('Workout name')).toHaveAccessibleDescription('Enter a name.');
    await type(user, 'Workout name', 'Chest');
    await done(user);
    await user.click(button('Change order'));
    expect(button('Move Chest up')).toHaveAttribute('aria-disabled', 'true');
    await user.click(button('Move Chest down'));
    expect(button('Move Chest down')).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Chest is now 2 of 2');
    await user.click(button('Move Dumbbell Row up'));
    expect(button('Move Dumbbell Row up')).toHaveFocus();
    await done(user);
    await openBench(user, 'Pull');
    await user.click(button('Remove from Pull'));
    await save(user);
    await screen.findByText('Winter strength is saved.');
    expect(lastPut(api).plannedWorkouts).toMatchObject([
      { id: 'pull', name: 'Pull', blocks: [{ exerciseId: 'dumbbell-row' }] },
      { id: 'push', name: 'Chest', blocks: [{ id: 'bench-push' }] },
    ]);
  });

  it('keeps the draft when the API refuses it or does not answer', async () => {
    const { api, user, path } = open('/programs/program-1', { 'PUT /api/programs/program-1': failure(400, 'validation') });
    await screen.findByLabelText('Program name');
    await type(user, 'Program name', 'Spring strength');
    await save(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Something you entered does not fit.');
    expect(field('Program name')).toHaveValue('Spring strength');
    api.set({ 'PUT /api/programs/program-1': OFFLINE });
    await save(user);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No connection.'));
    api.set({ 'PUT /api/programs/program-1': failure(404, 'not_found') });
    await save(user);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('This program was deleted'));
    expect(field('Program name')).toHaveValue('Spring strength');
    expect(path()).toBe('/programs/program-1');
  });

  it('never saves over a program that changed meanwhile', async () => {
    const { api, user } = open('/programs/program-1');
    await screen.findByLabelText('Program name');
    await type(user, 'Program name', 'Spring strength');
    const finished = shared({ version: 5, name: 'Winter power' });
    api.set({
      'PUT /api/programs/program-1': failure(409, 'program_changed'),
      'GET /api/programs/program-1': finished,
    });
    await save(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Loading the program as it is now drops them.');
    expect(field('Program name')).toHaveValue('Spring strength');
    expect(screen.queryByRole('button', { name: 'Save program' })).not.toBeInTheDocument();
    await user.click(button('Drop my changes and load it'));
    await waitFor(() => expect(field('Program name')).toHaveValue('Winter power'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    api.set({ 'PUT /api/programs/program-1': shared({ version: 6 }) });
    await type(user, 'Program name', 'Spring power');
    await save(user);
    await screen.findByRole('status');
    expect(lastPut(api)).toMatchObject({ version: 5, name: 'Spring power' });
  });

  it('knows its own change when only the answer was lost', async () => {
    const { api, user, path } = open('/programs/program-1', { 'PUT /api/programs/program-1': OFFLINE });
    await screen.findByLabelText('Program name');
    await type(user, 'Program name', 'Spring strength');
    await save(user);
    await screen.findByRole('alert');
    api.set({
      'PUT /api/programs/program-1': failure(409, 'program_changed'),
      'GET /api/programs/program-1': shared({ version: 5, name: 'Spring strength' }),
    });
    await save(user);
    await waitFor(() => expect(path()).toBe('/programs'));
  });

  it('goes on after a lost answer even if the draft was changed since', async () => {
    const { api, user, path } = open('/programs/program-1', { 'PUT /api/programs/program-1': OFFLINE });
    await screen.findByLabelText('Program name');
    await type(user, 'Program name', 'Spring');
    await save(user);
    await screen.findByRole('alert');
    const own = shared({ version: 5, name: 'Spring' });
    api.set({
      'GET /api/programs/program-1': own,
      'PUT /api/programs/program-1': (body: unknown) =>
        (body as ProgramUpdate).version === 5 ? { ...own, ...(body as ProgramUpdate), version: 6 } : failure(409, 'program_changed'),
    });
    await user.type(field('Program name'), ' strength');
    await save(user);
    await waitFor(() => expect(path()).toBe('/programs'));
    expect(lastPut(api)).toMatchObject({ version: 5, name: 'Spring strength' });
  });

  it('starts from the program as it is, not as it was when last seen', async () => {
    const { api, client, router } = open('/programs');
    await screen.findByText('Winter strength');
    act(() => client.setQueryData(queryKeys.program('program-1'), shared({ version: 1, name: 'Old' })));
    const late = lateAnswer();
    api.set({ 'GET /api/programs/program-1': late.route });
    await act(() => router.navigate('/programs/program-1'));
    expect(screen.queryByLabelText('Program name')).not.toBeInTheDocument();
    await late.arrive(shared());
    expect(await screen.findByLabelText('Program name')).toHaveValue('Winter strength');
  });

  it('says that fewer weeks finish it', async () => {
    const { user } = open('/programs/program-1');
    await screen.findByLabelText('Program name');
    await type(user, 'Weeks', '2');
    expect(field('Weeks')).toHaveAccessibleDescription('You are in week 3, so this finishes the program.');
  });

  it('says that removing the last workout still to come finishes it', async () => {
    const last = shared({ weeks: 3, nextPlannedWorkoutId: 'pull' });
    const { user } = open('/programs/program-1', { 'GET /api/programs/program-1': last });
    const text = 'No workout is left in week 3, the last one, so this finishes the program.';
    await user.click(await screen.findByRole('button', { name: 'Change Push' }));
    await user.click(button('Remove this workout'));
    expect(screen.queryByText(text)).not.toBeInTheDocument();
    // Another one in its place is still to come.
    await user.click(button('Add workout'));
    await user.click(button('Change Pull'));
    await user.click(button('Remove this workout'));
    expect(screen.queryByText(text)).not.toBeInTheDocument();
  });

  it('says so only while nothing takes the place of the removed one', async () => {
    const last = shared({ weeks: 3, nextPlannedWorkoutId: 'pull' });
    const { user } = open('/programs/program-1', { 'GET /api/programs/program-1': last });
    const text = 'No workout is left in week 3, the last one, so this finishes the program.';
    await user.click(await screen.findByRole('button', { name: 'Change Pull' }));
    await user.click(button('Remove this workout'));
    expect(screen.getByText(text)).toBeVisible();
    await user.click(button('More: Weeks'));
    expect(screen.queryByText(text)).not.toBeInTheDocument();
    await user.click(button('Less: Weeks'));
    await user.click(button('Add workout'));
    expect(screen.queryByText(text)).not.toBeInTheDocument();
  });

  it('says when it no longer exists', async () => {
    open('/programs/program-1', { 'GET /api/programs/program-1': failure(404, 'not_found') });
    expect(await screen.findByRole('alert')).toHaveTextContent('This no longer exists.');
  });
});

describe('leaving', () => {
  const unload = () => {
    const event = new Event('beforeunload', { cancelable: true });
    fireEvent(window, event);
    return event.defaultPrevented;
  };

  it('asks first when something is not saved, whichever way it goes', async () => {
    const { user, router, path } = open('/programs');
    await user.click(await screen.findByRole('button', { name: /Winter strength/ }));
    await user.click(screen.getByRole('link', { name: 'Edit program' }));
    await screen.findByLabelText('Program name');
    expect(unload()).toBe(false);
    await type(user, 'Program name', 'Spring');
    expect(unload()).toBe(true);

    const ways = [
      () => user.click(screen.getByRole('link', { name: 'Home' })),
      () => user.click(screen.getByRole('link', { name: 'Back' })),
      () => act(() => router.navigate(-1)),
    ];
    for (const leave of ways) {
      await leave();
      expect(await screen.findByRole('heading', { name: 'Leave without saving?' })).toBeVisible();
      expect(path()).toBe('/programs/program-1');
      await user.click(button('Keep editing'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(field('Program name')).toHaveValue('Spring');
    }
    await user.click(screen.getByRole('link', { name: 'Home' }));
    await user.click(await screen.findByRole('button', { name: 'Leave without saving' }));
    expect(path()).toBe('/');
    expect(unload()).toBe(false);
  });

  it('asks when only an open sheet holds a change', async () => {
    const { user, router, path } = open('/programs/program-1');
    await openBench(user, 'Push');
    await user.click(button('More: Sets'));
    await act(() => router.navigate('/'));
    expect(await screen.findByRole('heading', { name: 'Leave without saving?' })).toBeVisible();
    expect(path()).toBe('/programs/program-1');
  });

  it('does not ask when nothing was changed, or it was changed back', async () => {
    const { user, path } = open('/programs/program-1');
    await screen.findByLabelText('Weeks');
    await user.click(button('More: Weeks'));
    await user.click(button('Less: Weeks'));
    await user.click(screen.getByRole('link', { name: 'Home' }));
    expect(path()).toBe('/');
  });
});

describe('when the sign-in ends with something not saved', () => {
  const NOTE = 'Your changes are back, but not saved yet.';
  const PUT = 'PUT /api/programs/program-1';
  const IVO = person({ id: 'p-ivo', username: 'ivo' });

  async function signIn(api: ReturnType<typeof fakeApi>, user: User, who = person()) {
    await user.type(await screen.findByLabelText('Username'), who.username);
    await user.type(screen.getByLabelText('Password'), 'a long password');
    api.set({ 'POST /api/auth/sign-in': who, 'GET /api/me': who });
    await user.click(button('Sign in'));
  }
  /** Changes the name and finds out on saving that the sign-in is over. */
  async function lose(path = '/programs/program-1') {
    const app = open(path, { [PUT]: SIGNED_OUT, 'POST /api/auth/sign-out': NO_CONTENT });
    await screen.findByLabelText('Program name');
    await type(app.user, 'Program name', 'Spring');
    app.api.set({ 'GET /api/me': SIGNED_OUT });
    await save(app.user);
    await screen.findByLabelText('Username');
    return app;
  }

  it('gives it back to the same person, who can save it', async () => {
    const { api, user, path } = await lose();
    await signIn(api, user);
    expect(await screen.findByLabelText('Program name')).toHaveValue('Spring');
    expect(path()).toBe('/programs/program-1');
    expect(screen.getByText(NOTE)).toBeVisible();
    const renamed = shared({ version: 5, name: 'Spring' });
    api.set({ [PUT]: renamed, 'GET /api/programs': { programs: [renamed] } });
    await save(user);
    expect(await screen.findByText('Spring is saved.')).toBeVisible();
    expect(lastPut(api)).toMatchObject({ version: 4, name: 'Spring' });

    // Saved, so there is nothing to give back any more.
    api.set({ 'GET /api/programs/program-1': shared({ version: 5, name: 'Spring' }) });
    await user.click(screen.getByRole('button', { name: /^Spring/ }));
    await user.click(screen.getByRole('link', { name: 'Edit program' }));
    await screen.findByLabelText('Program name');
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it('gives nothing to someone else, nor to the first person after them', async () => {
    const { api, client, user, router } = await lose();
    await signIn(api, user, IVO);
    await screen.findByRole('navigation');
    await act(() => router.navigate('/programs/program-1'));
    expect(await screen.findByLabelText('Program name')).toHaveValue('Winter strength');
    // Not by signing out, which would forget it in any case.
    api.set({ 'GET /api/me': SIGNED_OUT });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    await signIn(api, user);
    await screen.findByRole('navigation');
    await act(() => router.navigate('/programs/program-1'));
    expect(await screen.findByLabelText('Program name')).toHaveValue('Winter strength');
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it('forgets it when the person signs out', async () => {
    const { api, user, router } = await lose();
    // Their password was reset meanwhile, and they leave it at that.
    await signIn(api, user, person({ mustChangePassword: true }));
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    await signIn(api, user);
    await screen.findByRole('navigation');
    await act(() => router.navigate('/programs/program-1'));
    expect(await screen.findByLabelText('Program name')).toHaveValue('Winter strength');
  });

  it('forgets it when the person leaves without saving', async () => {
    const { api, user, router } = await lose();
    await signIn(api, user);
    await screen.findByText(NOTE);
    await user.click(screen.getByRole('link', { name: 'Home' }));
    await user.click(await screen.findByRole('button', { name: 'Leave without saving' }));
    await act(() => router.navigate('/programs/program-1'));
    expect(await screen.findByLabelText('Program name')).toHaveValue('Winter strength');
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it('gives back a new program with the id it was already sent with', async () => {
    const { api, user } = open('/programs/new', { 'POST /api/programs': OFFLINE });
    await user.type(await screen.findByLabelText('Program name'), 'Winter');
    await pick(user, 'Pull-Up');
    await done(user);
    await save(user);
    await screen.findByRole('alert');
    const { id } = api.lastBody('POST /api/programs') as NewProgramInput;
    api.set({ 'POST /api/programs': SIGNED_OUT, 'GET /api/me': SIGNED_OUT });
    await save(user);
    await signIn(api, user);
    expect(await screen.findByLabelText('Program name')).toHaveValue('Winter');
    expect(await screen.findByRole('button', { name: /Pull-Up/ })).toBeVisible();
    api.set({ 'POST /api/programs': (body: unknown) => asCreated(body as NewProgramInput) });
    await save(user);
    await waitFor(() => expect(api.lastBody('POST /api/programs')).toMatchObject({ id, name: 'Winter' }));
  });

  it('gives back an open sheet as it was', async () => {
    const { api, client, user } = open('/programs/program-1');
    await openBench(user, 'Push');
    await type(user, 'Weight, kg', '70');
    api.set({ 'GET /api/me': SIGNED_OUT });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    await signIn(api, user);
    expect(await screen.findByRole('dialog')).toHaveTextContent('Shares its target with Pull.');
    expect(field('Weight, kg')).toHaveValue('70');
    await done(user);
    expect(screen.getAllByText(/3 × 8–12, 70 kg/)).toHaveLength(2);
    expect(screen.getByText(NOTE)).toBeVisible();
  });

  it('knows a change that got through while the sign-in ended', async () => {
    const answer = lateAnswer();
    const { api, client, user, path } = open('/programs/program-1', { [PUT]: answer.route });
    await screen.findByLabelText('Program name');
    await type(user, 'Program name', 'Spring');
    await save(user);
    api.set({ 'GET /api/me': SIGNED_OUT });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    await screen.findByLabelText('Username');
    const own = shared({ version: 5, name: 'Spring' });
    await answer.arrive(own);
    api.set({
      'GET /api/programs/program-1': own,
      [PUT]: (body: unknown) =>
        (body as ProgramUpdate).version === 5 ? { ...own, ...(body as ProgramUpdate), version: 6 } : failure(409, 'program_changed'),
    });
    await signIn(api, user);
    await user.type(await screen.findByLabelText('Program name'), ' power');
    await save(user);
    await waitFor(() => expect(path()).toBe('/programs'));
    expect(lastPut(api)).toMatchObject({ version: 5, name: 'Spring power' });
  });

  it('starts afresh when nothing was changed', async () => {
    const { api, client, user } = open('/programs/program-1');
    await screen.findByLabelText('Program name');
    api.set({ 'GET /api/me': SIGNED_OUT });
    void client.invalidateQueries({ queryKey: queryKeys.me });
    api.set({ 'GET /api/programs/program-1': shared({ version: 9, name: 'Winter power' }) });
    await signIn(api, user);
    expect(await screen.findByLabelText('Program name')).toHaveValue('Winter power');
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });
});
