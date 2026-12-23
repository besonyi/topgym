import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Tx } from '../db/client';
import { exercises, plannedBlocks, programs, targets } from '../db/schema';
import { AppError } from '../http/errors';
import { checkFit, shareTargets } from './contents';
import { blockRows, raiseVersion } from './service';

type NewExercise = Pick<typeof exercises.$inferSelect, 'id' | 'measure' | 'takesAddedWeight' | 'defaultStepG'>;

interface Replacement {
  programId: string;
  plannedBlockId: string;
  /** The exercise the planned block should still have; 409 `program_changed` if it does not. */
  from: string;
  to: NewExercise;
}

/**
 * Gives one planned block another exercise with the same rule, sets and reps or seconds, and
 * answers with its target. As when a program is saved, that is the one another block already has
 * for this, as it stands, or else a new one without a weight. Every other block keeps its own. The
 * caller must already hold the program's lock and have checked whose it is.
 */
export async function replaceExercise(
  tx: Tx,
  { programId, plannedBlockId, from, to }: Replacement,
): Promise<typeof targets.$inferSelect> {
  const rows = await blockRows(tx, eq(programs.id, programId));
  const replaced = rows.find((row) => row.block.id === plannedBlockId);
  if (!replaced || replaced.target.exerciseId !== from) throw new AppError(409, 'program_changed');
  const { target: old, planned } = replaced;
  if (from === to.id) return old;

  const fresh = {
    ...old,
    id: randomUUID(),
    exerciseId: to.id,
    stepG: to.defaultStepG,
    values: { ...old.values, weightG: null },
    missCount: 0,
  };
  // Only what a person types is held to limits; the rules may have taken these numbers past them.
  checkFit(fresh, to);
  const shared = shareTargets(
    rows.map((row) => ({ ...(row === replaced ? fresh : row.target), ...row.block })),
    new Map(rows.map((row) => [row.block.id, row.target])),
  ).find(({ blocks }) => blocks.some((block) => block.id === plannedBlockId))!;
  const target = shared.kept ?? fresh;
  const others = rows.filter((row) => row !== replaced);
  if (others.some((row) => row.planned.id === planned.id && row.target.id === target.id)) {
    throw new AppError(400, 'duplicate_block');
  }

  if (target === fresh) await tx.insert(targets).values(fresh);
  await tx.update(plannedBlocks).set({ targetId: target.id }).where(eq(plannedBlocks.id, plannedBlockId));
  if (!others.some((row) => row.target.id === old.id)) await tx.delete(targets).where(eq(targets.id, old.id));
  await raiseVersion(tx, programId);
  return target;
}
