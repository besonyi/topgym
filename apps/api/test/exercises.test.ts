import type { ExerciseSummary } from '@topgym/shared';
import { eq } from 'drizzle-orm';
import { exercises } from '../src/db/schema';
import { loadExercises, seedExercises } from '../src/exercises/seed';
import { createTestApp, signIn } from './helpers';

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

describe('GET /api/exercises', () => {
  async function setUp() {
    const { app, db } = await createTestApp();
    await seedExercises(db);
    return { app, db, ana: await signIn(app, 'ana') };
  }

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
