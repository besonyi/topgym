import type { PlannedBlockInput } from './schemas';

/** What blocks must have in common to share a target. */
export type Scheme = Pick<PlannedBlockInput, 'exerciseId' | 'rule' | 'values'>;

/** The same text for the same exercise, rule, sets and reps or seconds, whatever the weight. */
export function schemeOf({ exerciseId, rule, values }: Scheme): string {
  const amount = values.kind === 'hold' ? [values.seconds] : [values.repsLow, values.repsHigh];
  return JSON.stringify([exerciseId, rule, values.kind, values.sets, ...amount]);
}

export interface TargetGroup<Block, Kept> {
  /** The target as it was saved; none for a new one. */
  kept?: Kept;
  /** The blocks that already had this target. */
  keepers: Block[];
  /** Every block on this target, in program order. */
  blocks: Block[];
}

/**
 * Which blocks share which target. `blocks` are in program order, and `savedTarget` gives the one
 * a block had when the program was last saved. A block that still fits its target keeps it, even if
 * the rules have made another one identical. Only a new or changed block looks for a match: a kept
 * target first, then others like itself.
 */
export function groupByTarget<Block extends Scheme, Kept extends Scheme & { id: string }>(
  blocks: Block[],
  savedTarget: (block: Block) => Kept | undefined,
): TargetGroup<Block, Kept>[] {
  type Group = TargetGroup<Block, Kept>;
  const kept = new Map<string, Group>();
  const groupOf = new Map<Block, Group>();
  for (const block of blocks) {
    const target = savedTarget(block);
    if (!target || schemeOf(target) !== schemeOf(block)) continue;
    const group = kept.get(target.id) ?? { kept: target, keepers: [], blocks: [] };
    group.keepers.push(block);
    kept.set(target.id, group);
    groupOf.set(block, group);
  }

  const byScheme = new Map<string, Group>();
  for (const group of kept.values()) {
    const scheme = schemeOf(group.kept!);
    if (!byScheme.has(scheme)) byScheme.set(scheme, group);
  }
  const all = new Set(kept.values());
  for (const block of blocks) {
    const scheme = schemeOf(block);
    const group: Group = groupOf.get(block) ?? byScheme.get(scheme) ?? { keepers: [], blocks: [] };
    if (!byScheme.has(scheme)) byScheme.set(scheme, group);
    group.blocks.push(block);
    all.add(group);
  }
  return [...all];
}
