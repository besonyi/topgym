import { randomUUID } from 'node:crypto';
import {
  TARGET_LIMITS,
  type PlannedBlockInput,
  type ProgramInput,
  type TargetNumber,
  type TargetValues,
} from '@topgym/shared';
import { inArray, sql } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { exercises, plannedBlocks, plannedWorkouts, targets } from '../db/schema';
import { AppError } from '../http/errors';

type TargetRow = typeof targets.$inferSelect;
type Exercise = Pick<typeof exercises.$inferSelect, 'id' | 'measure' | 'takesAddedWeight'>;
type PlacedBlock = PlannedBlockInput & { id: string };

/** A block that a program holds, with its planned workout and its target. */
interface HeldBlock {
  planned: { id: string };
  block: { id: string };
  target: TargetRow;
}

const invalid = () => new AppError(400, 'validation');

/** What a new or changed block must have in common with a target to share it. */
export function schemeOf({ exerciseId, rule, values }: Pick<PlannedBlockInput, 'exerciseId' | 'rule' | 'values'>): string {
  const amount = values.kind === 'hold' ? [values.seconds] : [values.repsLow, values.repsHigh];
  return JSON.stringify([exerciseId, rule, values.kind, values.sets, ...amount]);
}

interface SharedTarget {
  id: string;
  /** The target as it was stored; none for a new one. */
  kept?: TargetRow;
  /** The blocks that already had this target. */
  keepers: PlacedBlock[];
  /** Every block on this target, in program order. */
  blocks: PlacedBlock[];
}

/**
 * Which blocks share which target. `blocks` are in program order, and `before` holds the target
 * each one had. A block that still fits its target keeps it, even if the rules have made another
 * one identical. Only a new or changed block looks for a match: a kept target first, then others
 * like itself.
 */
function shareTargets(blocks: PlacedBlock[], before: Map<string, TargetRow>): SharedTarget[] {
  const kept = new Map<string, SharedTarget>();
  const targetOf = new Map<PlacedBlock, SharedTarget>();
  for (const block of blocks) {
    const row = before.get(block.id);
    if (!row || schemeOf(row) !== schemeOf(block)) continue;
    const target = kept.get(row.id) ?? { id: row.id, kept: row, keepers: [], blocks: [] };
    target.keepers.push(block);
    kept.set(row.id, target);
    targetOf.set(block, target);
  }

  const byScheme = new Map<string, SharedTarget>();
  for (const target of kept.values()) {
    const scheme = schemeOf(target.kept!);
    if (!byScheme.has(scheme)) byScheme.set(scheme, target);
  }
  const all = new Set(kept.values());
  for (const block of blocks) {
    const scheme = schemeOf(block);
    const fresh = { id: randomUUID(), keepers: [], blocks: [] };
    const target: SharedTarget = targetOf.get(block) ?? byScheme.get(scheme) ?? fresh;
    if (!byScheme.has(scheme)) byScheme.set(scheme, target);
    target.blocks.push(block);
    all.add(target);
  }
  return [...all];
}

/**
 * The weight of a target. A new one starts with the first weight given. On a kept one only the
 * blocks that already had it count: the first with another weight than the stored one changes it by
 * hand, and it is cleared when none of them has a weight. Blocks that join take over its weight.
 */
function weightOf({ kept, keepers, blocks }: SharedTarget): number | null {
  const given = (kept ? keepers : blocks).flatMap((block) => block.values.weightG ?? []);
  if (!kept || given.length === 0) return given[0] ?? null;
  return given.find((weightG) => weightG !== kept.values.weightG) ?? kept.values.weightG;
}

function targetRow(programId: string, target: SharedTarget): TargetRow {
  const { id, kept, blocks } = target;
  const [{ exerciseId, rule, stepG, values }] = blocks;
  if (blocks.some((block) => block.stepG !== stepG)) throw invalid();
  const weightG = weightOf(target);
  const missCount = kept && kept.values.weightG === weightG ? kept.missCount : 0;
  return { id, programId, exerciseId, rule, stepG, values: { ...values, weightG }, missCount };
}

/** A number past its limit is allowed only where the rules had already taken a target to it. */
function withinLimits(values: TargetValues, known: TargetValues[]): boolean {
  const { kind: _kind, ...numbers } = values;
  return (Object.entries(numbers) as Array<[TargetNumber, number | null]>).every(([name, value]) => {
    const { min, max } = TARGET_LIMITS[name];
    const has = (other: Partial<Record<TargetNumber, number | null>>) => other[name] === value;
    return value === null || (value >= min && value <= max) || known.some(has);
  });
}

const KIND_OF_MEASURE = { weight_reps: 'reps', bodyweight_reps: 'reps', duration: 'hold', distance_time: null } as const;

/** `known` are the values that targets of this exercise already have in the program. */
export function checkBlock(
  { values, stepG }: Pick<PlannedBlockInput, 'values' | 'stepG'>,
  exercise: Exercise | undefined,
  known: TargetValues[],
): void {
  if (!exercise) throw invalid();
  if (values.kind !== KIND_OF_MEASURE[exercise.measure]) throw new AppError(400, 'measure_mismatch');
  const weighted = exercise.measure === 'weight_reps';
  if (weighted && stepG === 0) throw invalid();
  if (values.weightG !== null && !weighted && !exercise.takesAddedWeight) throw invalid();
  if (!withinLimits(values, known)) throw invalid();
}

/** Every id that was given has to be one of `known`, and is given once. */
function checkIds(given: Array<{ id?: string }>, known: string[]): void {
  const ids = given.flatMap(({ id }) => id ?? []);
  if (new Set(ids).size !== ids.length || ids.some((id) => !known.includes(id))) throw invalid();
}

/** Checks a program against what it held before, and gives the rows it is to hold. */
export async function planContents(tx: Tx, programId: string, input: ProgramInput, before: HeldBlock[]) {
  const inputBlocks = input.plannedWorkouts.flatMap((planned) => planned.blocks);
  checkIds(input.plannedWorkouts, before.map((row) => row.planned.id));
  checkIds(inputBlocks, before.map((row) => row.block.id));

  const exerciseIds = [...new Set(inputBlocks.map((block) => block.exerciseId))];
  const found = await tx
    .select({ id: exercises.id, measure: exercises.measure, takesAddedWeight: exercises.takesAddedWeight })
    .from(exercises)
    .where(inArray(exercises.id, exerciseIds));
  for (const block of inputBlocks) {
    const known = before.filter((row) => row.target.exerciseId === block.exerciseId).map((row) => row.target.values);
    checkBlock(block, found.find((exercise) => exercise.id === block.exerciseId), known);
  }

  const placed = input.plannedWorkouts.map((planned) => ({
    id: planned.id ?? randomUUID(),
    name: planned.name,
    blocks: planned.blocks.map((block) => ({ ...block, id: block.id ?? randomUUID() })),
  }));
  const shared = shareTargets(
    placed.flatMap((planned) => planned.blocks),
    new Map(before.map((row) => [row.block.id, row.target])),
  );
  const targetOf = new Map(shared.flatMap(({ id, blocks }) => blocks.map((block) => [block.id, id] as const)));
  for (const { blocks } of placed) {
    if (new Set(blocks.map(({ id }) => targetOf.get(id))).size !== blocks.length) {
      throw new AppError(400, 'duplicate_block');
    }
  }
  return {
    days: placed.map(({ id, name }, position) => ({ id, programId, position, name })),
    targets: shared.map((target) => targetRow(programId, target)),
    blocks: placed.flatMap((planned) =>
      planned.blocks.map(({ id, restSeconds }, position) => ({
        id,
        plannedWorkoutId: planned.id,
        position,
        restSeconds,
        targetId: targetOf.get(id)!,
      })),
    ),
  };
}
type Contents = Awaited<ReturnType<typeof planContents>>;

const excluded = (column: { name: string }) => sql`excluded.${sql.identifier(column.name)}`;

/** Adds what is new and updates the rest in place, so that ids stay. */
export async function writeContents(tx: Tx, contents: Contents): Promise<void> {
  await tx
    .insert(targets)
    .values(contents.targets)
    .onConflictDoUpdate({
      target: targets.id,
      set: {
        stepG: excluded(targets.stepG),
        values: excluded(targets.values),
        missCount: excluded(targets.missCount),
      },
    });
  await tx
    .insert(plannedWorkouts)
    .values(contents.days)
    .onConflictDoUpdate({
      target: plannedWorkouts.id,
      set: { position: excluded(plannedWorkouts.position), name: excluded(plannedWorkouts.name) },
    });
  await tx
    .insert(plannedBlocks)
    .values(contents.blocks)
    .onConflictDoUpdate({
      target: plannedBlocks.id,
      set: {
        plannedWorkoutId: excluded(plannedBlocks.plannedWorkoutId),
        position: excluded(plannedBlocks.position),
        restSeconds: excluded(plannedBlocks.restSeconds),
        targetId: excluded(plannedBlocks.targetId),
      },
    });
}

/** Deletes what a program held before and no longer does. */
export async function removeLeftOver(tx: Tx, before: HeldBlock[], contents: Contents): Promise<void> {
  const gone = (held: Array<{ id: string }>, kept: Array<{ id: string }>) => {
    const ids = new Set(kept.map((row) => row.id));
    return held.map((row) => row.id).filter((id) => !ids.has(id));
  };
  await tx.delete(plannedBlocks).where(inArray(plannedBlocks.id, gone(before.map((row) => row.block), contents.blocks)));
  await tx.delete(plannedWorkouts).where(inArray(plannedWorkouts.id, gone(before.map((row) => row.planned), contents.days)));
  await tx.delete(targets).where(inArray(targets.id, gone(before.map((row) => row.target), contents.targets)));
}
