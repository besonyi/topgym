import { randomUUID } from 'node:crypto';
import type { FinishSummary, PlannedBlockInput, ProgramInput, ProgramView, SetInput, WorkoutView } from '@topgym/shared';
import { sql } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import type { Db } from '../src/db/client';
import {
  plannedBlocks,
  plannedWorkouts,
  programs,
  targetChanges,
  targets,
  workoutBlocks,
  workouts,
  workoutSets,
} from '../src/db/schema';
import { seedExercises } from '../src/exercises/seed';
import { program } from './builders';
import { createTestApp, signIn, type Caller } from './helpers';

export async function setUp() {
  const { app, db, clock } = await createTestApp();
  await seedExercises(db);
  return { app, db, clock, ana: await signIn(app, 'ana') };
}

export function ok<T>(response: LightMyRequestResponse): T {
  expect(response.statusCode, response.body).toBe(200);
  return response.json();
}

export const readProgram = async (call: Caller, id: string) => ok<ProgramView>(await call('GET', `/api/programs/${id}`));
export async function activate(call: Caller, input: ProgramInput): Promise<ProgramView> {
  const { id } = ok<ProgramView>(await call('POST', '/api/programs', { ...input, id: randomUUID() }));
  return ok(await call('POST', `/api/programs/${id}/activate`));
}

export const start = async (call: Caller, programId?: string) =>
  ok<WorkoutView>(await call('POST', '/api/workouts', { programId }));
export const current = async (call: Caller) => ok<WorkoutView | null>(await call('GET', '/api/workouts/current'));
/** Starts a workout of a new program with these blocks. */
export async function startWith(call: Caller, ...blocks: PlannedBlockInput[]) {
  const view = await activate(call, program([blocks]));
  return { program: view, workout: await start(call, view.id) };
}

/** A set of squats, unless changed. */
export const aSet = (blockId: string, more: Partial<SetInput> = {}): SetInput => ({
  blockId,
  exerciseId: 'barbell-squat',
  position: 0,
  reps: 5,
  seconds: null,
  weightG: 60_000,
  warmUp: false,
  ...more,
});
export const put = (call: Caller, workoutId: string, setId: string, body: object) =>
  call('PUT', `/api/workouts/${workoutId}/sets/${setId}`, body);
export const log = async (call: Caller, workoutId: string, body: SetInput) =>
  ok<WorkoutView>(await put(call, workoutId, randomUUID(), body));

/** Logs these sets in one block, in this order; what they leave out is as in `aSet`. */
export async function logAll(call: Caller, workout: WorkoutView, index: number, sets: Array<Partial<SetInput>>) {
  const { id: blockId, exerciseId } = workout.blocks[index];
  const ids: string[] = [];
  for (const [position, set] of sets.entries()) {
    ids.push(randomUUID());
    ok(await put(call, workout.id, ids[position], aSet(blockId, { exerciseId, position, ...set })));
  }
  return ids;
}
/** This many times the same set. */
export const times = (count: number, set: Partial<SetInput> = {}) => Array.from({ length: count }, () => set);

export const add = (call: Caller, workoutId: string, exerciseId: string, position = 0, id: string = randomUUID()) =>
  call('POST', `/api/workouts/${workoutId}/blocks`, { id, exerciseId, position });
export const swap = (call: Caller, workout: WorkoutView, index: number, exerciseId: string, permanent = false) =>
  call('POST', `/api/workouts/${workout.id}/blocks/${workout.blocks[index].id}/swap`, { exerciseId, permanent });

export const finish = async (call: Caller, workoutId: string) =>
  ok<FinishSummary>(await call('POST', `/api/workouts/${workoutId}/finish`));

export const programRows = async (db: Db) => [
  await db.select().from(programs).orderBy(programs.id),
  await db.select().from(plannedWorkouts).orderBy(plannedWorkouts.id),
  await db.select().from(plannedBlocks).orderBy(plannedBlocks.id),
  await db.select().from(targets).orderBy(targets.id),
];
export const everything = async (db: Db) => [
  ...(await programRows(db)),
  await db.select().from(workouts).orderBy(workouts.id),
  await db.select().from(workoutBlocks).orderBy(workoutBlocks.id),
  await db.select().from(workoutSets).orderBy(workoutSets.id),
  await db.select().from(targetChanges).orderBy(targetChanges.workoutBlockId),
];

/** The targets of a program, block by block, as the rules see them. */
export const targetsOf = ({ plannedWorkouts: days }: ProgramView) =>
  days.map(({ blocks }) => blocks.map(({ values, missCount }) => ({ values, missCount })));

export const NOT_FOUND = [404, { error: 'not_found' }];

/** Until this many of the requests that were sent wait for a lock. */
export const waitingForLocks = (db: Db, count: number) =>
  vi.waitFor(async () => {
    const waiting = await db.execute(
      sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
    );
    expect(waiting).toHaveLength(count);
  });
