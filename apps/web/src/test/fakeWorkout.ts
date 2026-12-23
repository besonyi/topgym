import type { AddBlockInput, MoveBlockInput, SetInput, SwapInput, WorkoutBlockView, WorkoutView } from '@topgym/shared';
import { failure } from './fakeApi';
import { workoutBlock } from './fixtures';

/**
 * The API's side of one workout in progress: it stores what it is sent, refuses what the real one
 * refuses, and answers as it does.
 * `more` routes come before its own, for answers that fail.
 */
export function fakeWorkout(initial: WorkoutView) {
  let now = initial;
  const own = `/api/workouts/${initial.id}`;
  const idOf = (route: string, part = 5) => route.split('/')[part];
  const blocks = (change: (blocks: WorkoutBlockView[]) => WorkoutBlockView[]) =>
    (now = { ...now, blocks: change(now.blocks) });
  const inBlock = (id: string, change: (block: WorkoutBlockView) => WorkoutBlockView) =>
    blocks((all) => all.map((block) => (block.id === id ? change(block) : block)));

  const routes = {
    'GET /api/workouts/current': () => (now.finishedAt ? null : now),
    [`GET ${own}`]: () => now,
    [`PUT ${own}/sets/*`]: (body: unknown, route: string) => {
      const { blockId, exerciseId, ...values } = body as SetInput;
      const id = idOf(route);
      const block = now.blocks.find((one) => one.id === blockId);
      if (!block) return failure(404, 'not_found');
      const holder = now.blocks.find(({ sets }) => sets.some((set) => set.id === id));
      if (holder && holder !== block) return failure(400, 'validation');
      if (block.exerciseId !== exerciseId) return failure(409, 'exercise_changed');
      return inBlock(blockId, (block) => ({
        ...block,
        sets: [...block.sets.filter((set) => set.id !== id), { id, ...values, loggedAt: new Date().toISOString() }].sort(
          (a, b) => a.position - b.position,
        ),
      }));
    },
    [`DELETE ${own}/sets/*`]: (_body: unknown, route: string) =>
      blocks((all) => all.map((block) => ({ ...block, sets: block.sets.filter(({ id }) => id !== idOf(route)) }))),
    [`POST ${own}/blocks`]: (body: unknown) => {
      const { id, exerciseId, position } = body as AddBlockInput;
      // Adding it again is harmless. The same exercise with another id is a second one.
      if (now.blocks.some((block) => block.id === id)) return now;
      return blocks((all) => all.toSpliced(position, 0, workoutBlock(exerciseId, null, { id })));
    },
    [`PATCH ${own}/blocks/*`]: (body: unknown, route: string) =>
      blocks((all) => {
        const moved = all.find(({ id }) => id === idOf(route))!;
        return all.filter((block) => block !== moved).toSpliced((body as MoveBlockInput).position, 0, moved);
      }),
    [`DELETE ${own}/blocks/*`]: (_body: unknown, route: string) =>
      blocks((all) => all.filter(({ id }) => id !== idOf(route))),
    [`POST ${own}/blocks/*/swap`]: (body: unknown, route: string) => {
      const swapped = now.blocks.find(({ id }) => id === idOf(route));
      if (!swapped) return failure(404, 'not_found');
      if (swapped.sets.length > 0) return failure(409, 'block_has_sets');
      return inBlock(swapped.id, (block) => ({
        ...block,
        exerciseId: (body as SwapInput).exerciseId,
        swapped: true,
        target: null,
        stepG: null,
        lastSets: [],
      }));
    },
    [`POST ${own}/finish`]: () => {
      now = { ...now, finishedAt: '2026-12-23T18:00:00.000Z' };
      return { workout: now, changes: [] };
    },
  };
  return {
    routes,
    /** Changes the workout behind the app's back, as another phone would. */
    change: (more: Partial<WorkoutView>) => (now = { ...now, ...more }),
    get now() {
      return now;
    },
  };
}
