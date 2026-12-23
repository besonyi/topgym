import type { ExerciseSummary, WorkoutView } from '@topgym/shared';
import { eq } from 'drizzle-orm';
import { exercises } from '../src/db/schema';
import { loadExercises, seedExercises } from '../src/exercises/seed';
import { bench, block, program, reps } from './builders';
import { createTestApp, signIn } from './helpers';
import { activate, add, logAll, ok, setUp, start } from './training';

describe('loading the exercise list into the database', () => {
  it('keeps 711 rows when it runs twice', async () => {
    const { db } = await createTestApp();
    await seedExercises(db);
    await seedExercises(db);
    expect(await db.$count(exercises)).toBe(711);
  });

  it('updates a changed value in place', async () => {
    const { db } = await createTestApp();
    await seedExercises(db);
    const before = await db.select().from(exercises).orderBy(exercises.id);
    const changed = loadExercises().map((row) =>
      row.id === 'burpee' ? { ...row, measure: 'duration' as const, aliases: ['Changed'] } : row,
    );

    await seedExercises(db, changed);

    const after = await db.select().from(exercises).orderBy(exercises.id);
    expect(after).toEqual(
      before.map((row) => (row.id === 'burpee' ? { ...row, measure: 'duration', aliases: ['Changed'] } : row)),
    );
  });

  it('keeps a Romanian name that is already there', async () => {
    const { db } = await createTestApp();
    await seedExercises(db);
    await db.update(exercises).set({ nameRo: 'Flotări' }).where(eq(exercises.id, 'push-up'));
    await seedExercises(db);
    const [row] = await db.select().from(exercises).where(eq(exercises.id, 'push-up'));
    expect(row.nameRo).toBe('Flotări');
  });

  it('stops, naming the exercise and changing nothing, when one is gone from the files', async () => {
    const { db } = await createTestApp();
    await seedExercises(db);
    const without = loadExercises()
      .filter((row) => row.id !== 'burpee')
      .map((row) => ({ ...row, nameEn: 'Changed' }));

    await expect(seedExercises(db, without)).rejects.toThrow(/burpee/);

    expect(await db.$count(exercises)).toBe(711);
    expect(await db.$count(exercises, eq(exercises.nameEn, 'Changed'))).toBe(0);
  });
});

describe('a data file that measures an exercise in another way', () => {
  type Row = ReturnType<typeof loadExercises>[number];
  const WITH = {
    'another measure': { id: 'barbell-squat', change: { measure: 'bodyweight_reps' } },
    'no added weight any more': { id: 'pull-ups', change: { takesAddedWeight: false } },
    'help instead of weight': { id: 'barbell-squat', change: { weightIsAssistance: true } },
  } satisfies Record<string, { id: string; change: Partial<Row> }>;
  const changed = (id: string, change: Partial<Row>) =>
    loadExercises().map((row) => (row.id === id ? { ...row, ...change } : { ...row, nameEn: 'Changed' }));

  it.each(Object.entries(WITH))('is refused for one with a target: %s', async (_name, { id, change }) => {
    const { db, ana } = await setUp();
    const values = reps(3, 5, 5, id === 'pull-ups' ? null : 60_000);
    await activate(ana, program([[block(id, values)]]));
    await expect(seedExercises(db, changed(id, change))).rejects.toThrow(id);
    expect(await db.$count(exercises, eq(exercises.nameEn, 'Changed'))).toBe(0);
  });

  it.each(Object.entries(WITH))('is refused for one with sets: %s', async (_name, { id, change }) => {
    const { db, ana } = await setUp();
    const workout = await start(ana);
    const added = ok<WorkoutView>(await add(ana, workout.id, id));
    // Without a set there is nothing yet to break.
    await seedExercises(db, changed(id, change));
    await seedExercises(db);
    await logAll(ana, added, 0, [{}]);
    await expect(seedExercises(db, changed(id, change))).rejects.toThrow(id);
  });

  it.each(Object.entries(WITH))('is taken for one that nobody uses: %s', async (_name, { id, change }) => {
    const { db, ana } = await setUp();
    await activate(ana, program([[bench()]]));
    await seedExercises(db, changed(id, change));
    const [row] = await db.select().from(exercises).where(eq(exercises.id, id));
    expect(row).toMatchObject(change);
  });

  it('may add what was not there: added weight', async () => {
    const { db, ana } = await setUp();
    await activate(ana, program([[block('push-up', reps(3, 5, 5))]]));
    await db.update(exercises).set({ takesAddedWeight: false }).where(eq(exercises.id, 'push-up'));
    await seedExercises(db, changed('push-up', { takesAddedWeight: true }));
    expect(await db.$count(exercises, eq(exercises.nameEn, 'Changed'))).toBe(710);
  });
});

describe('GET /api/exercises', () => {
  it('answers 401 without a sign-in', async () => {
    const { app } = await setUp();
    const response = await app.inject({ url: '/api/exercises' });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'unauthenticated' });
  });

  it('answers the full list', async () => {
    const { ana } = await setUp();
    const response = await ana('GET', '/api/exercises');
    expect(response.statusCode).toBe(200);
    const list = (response.json() as { exercises: ExerciseSummary[] }).exercises;
    expect(list).toHaveLength(711);
    expect(list.find((exercise) => exercise.id === 'barbell-bench-press')).toEqual({
      id: 'barbell-bench-press',
      nameEn: 'Barbell Bench Press',
      nameRo: null,
      aliases: expect.arrayContaining(['Bench Press']),
      primaryMuscles: ['Chest'],
      secondaryMuscles: expect.arrayContaining(['Triceps']),
      equipment: ['Barbell', 'Bench'],
      measure: 'weight_reps',
      takesAddedWeight: false,
      weightIsAssistance: false,
      defaultStepG: 2500,
    });
    expect(list.find((exercise) => exercise.id === 'dumbbell-curl')).toMatchObject({ defaultStepG: 1000 });
  });

  it('answers 304 to its own ETag until the list changes', async () => {
    const { db, ana } = await setUp();
    const first = await ana('GET', '/api/exercises');
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^W\/"[^"]+"$/);

    const again = await ana('GET', '/api/exercises', undefined, { 'if-none-match': etag });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe('');
    expect(again.headers.etag).toBe(etag);

    await db.update(exercises).set({ nameEn: 'Changed' }).where(eq(exercises.id, 'burpee'));
    const changed = await ana('GET', '/api/exercises', undefined, { 'if-none-match': etag });
    expect(changed.statusCode).toBe(200);
    expect(changed.headers.etag).not.toBe(etag);
  });
});
