import type { WorkoutBlockView, WorkoutView } from '@topgym/shared';

type Block = Pick<WorkoutBlockView, 'id' | 'target' | 'sets'>;

/** Warm-ups count for nothing. */
export const workingSets = ({ sets }: Pick<Block, 'sets'>) => sets.filter(({ warmUp }) => !warmUp);

/** Whether the target has all its sets. Without a target nothing says how many, so it never has. */
export const isComplete = (block: Block): boolean =>
  block.target !== null && workingSets(block).length >= block.target.sets;

/** Still to be done: sets of its target are left, or it has none at all. */
const isOpen = (block: Block): boolean =>
  block.target ? !isComplete(block) : workingSets(block).length === 0;

/** What comes after an exercise: the next one still to be done, or one before it that was left out. */
export function nextOpenBlock<One extends Block>(blocks: One[], id: string): One | undefined {
  const at = blocks.findIndex((block) => block.id === id);
  return [...blocks.slice(at + 1), ...blocks.slice(0, Math.max(at, 0))].find(isOpen);
}

/** Where to go on when the workout is opened: where the latest set was, or after that. */
export function firstBlock<One extends WorkoutBlockView>({ blocks }: { blocks: One[] }): One | undefined {
  const latest = (block: One) => block.sets.reduce((max, { loggedAt }) => (loggedAt > max ? loggedAt : max), '');
  const last = blocks.reduce<One | undefined>(
    (best, block) => (latest(block) > (best ? latest(best) : '') ? block : best),
    undefined,
  );
  if (!last) return blocks[0];
  return isComplete(last) ? (nextOpenBlock(blocks, last.id) ?? last) : last;
}

/** How many sets the program still asks for. */
export const setsLeft = ({ blocks }: Pick<WorkoutView, 'blocks'>): number =>
  blocks.reduce((sum, block) => sum + Math.max(0, (block.target?.sets ?? 0) - workingSets(block).length), 0);

/** The place of a new set, after every other one of its block. */
export const nextPosition = ({ sets }: Pick<Block, 'sets'>): number =>
  sets.reduce((max, { position }) => Math.max(max, position + 1), 0);
