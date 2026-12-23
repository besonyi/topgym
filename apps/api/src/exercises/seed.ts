import { readFileSync } from 'node:fs';
import { defaultStepG, MEASURES } from '@topgym/shared';
import { eq, exists, getTableColumns, notInArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db, Tx } from '../db/client';
import { exercises, targets, workoutBlocks, workoutSets } from '../db/schema';

/** An exercise as the data files give it. They hold no Romanian name yet. */
export type ExerciseRow = Omit<typeof exercises.$inferSelect, 'nameRo'>;

const movekitSchema = z.object({
  exercises: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      aliases: z.array(z.string()),
      primaryMuscles: z.array(z.string()),
      secondaryMuscles: z.array(z.string()),
      equipment: z.array(z.string()),
    }),
  ),
});

const overlaySchema = z.record(
  z.string(),
  z.strictObject({
    measure: z.enum(MEASURES),
    takesAddedWeight: z.boolean(),
    weightIsAssistance: z.boolean(),
  }),
);

const readData = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../data/${name}`, import.meta.url), 'utf8'));

/** The exercise list of `data/`: MoveKit's facts joined with how we measure each exercise. */
export function loadExercises(): ExerciseRow[] {
  const overlay = overlaySchema.parse(readData('overlay.json'));
  return movekitSchema.parse(readData('movekit.json')).exercises.map(({ slug, name, ...exercise }) => {
    const facts = overlay[slug];
    if (!facts) throw new Error(`overlay.json does not say how "${slug}" is measured`);
    return { id: slug, nameEn: name, ...exercise, ...facts, defaultStepG: defaultStepG(exercise.equipment) };
  });
}

/** Exercises with a target or a set, which says something else once they are measured in another way. */
function usedExercises(tx: Tx) {
  const withTarget = tx.select().from(targets).where(eq(targets.exerciseId, exercises.id));
  const withSet = tx
    .select()
    .from(workoutBlocks)
    .innerJoin(workoutSets, eq(workoutSets.workoutBlockId, workoutBlocks.id))
    .where(eq(workoutBlocks.exerciseId, exercises.id));
  return tx.select().from(exercises).where(or(exists(withTarget), exists(withSet))).orderBy(exercises.id);
}

const isMeasuredAnew = (before: typeof exercises.$inferSelect, after: ExerciseRow): boolean =>
  before.measure !== after.measure ||
  before.weightIsAssistance !== after.weightIsAssistance ||
  (before.takesAddedWeight && !after.takesAddedWeight);

/**
 * Brings the exercises table in line with the data files. Nothing is ever removed: past workouts
 * refer to their exercises, so one that is gone from the files stops the start instead. So does one
 * that people use and that the files now measure in another way.
 */
export async function seedExercises(db: Db, rows: ExerciseRow[] = loadExercises()): Promise<void> {
  const { id: _id, nameRo: _nameRo, ...updated } = getTableColumns(exercises);
  const fromFiles = Object.fromEntries(
    Object.entries(updated).map(([key, column]) => [key, sql`excluded.${sql.identifier(column.name)}`]),
  );
  await db.transaction(async (tx) => {
    const gone = await tx
      .select({ id: exercises.id })
      .from(exercises)
      .where(notInArray(exercises.id, rows.map((row) => row.id)))
      .orderBy(exercises.id);
    if (gone.length > 0) {
      const names = gone.map((row) => row.id).join(', ');
      throw new Error(`These exercises are in the database but no longer in the data files: ${names}`);
    }
    const fromFile = new Map(rows.map((row) => [row.id, row]));
    const anew = (await usedExercises(tx)).filter((used) => isMeasuredAnew(used, fromFile.get(used.id)!));
    if (anew.length > 0) {
      const names = anew.map((row) => row.id).join(', ');
      throw new Error(`These exercises are in use, but the data files now measure them in another way: ${names}`);
    }
    await tx.insert(exercises).values(rows).onConflictDoUpdate({ target: exercises.id, set: fromFiles });
  });
}
