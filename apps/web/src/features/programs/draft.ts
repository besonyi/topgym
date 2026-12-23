import {
  DEFAULT_REST_SECONDS,
  groupByTarget,
  type ExerciseSummary,
  type PlannedBlockInput,
  type ProgramInput,
  type ProgramView,
  type Scheme,
  type TargetValues,
} from '@topgym/shared';

/**
 * A program while it is edited. Every change here gives a new draft, in which blocks that share a
 * target always have the same weight and step, as they will once it is saved.
 */
export interface Draft extends ProgramInput {
  plannedWorkouts: DraftWorkout[];
}

export interface DraftWorkout {
  /** Tells planned workouts apart on screen, also those that are not saved yet and have no id. */
  key: string;
  id?: string;
  name: string;
  blocks: DraftBlock[];
}

export interface DraftBlock extends PlannedBlockInput {
  key: string;
  /** The target it had when the program was loaded; it keeps that one as long as it fits. */
  saved?: Scheme & { id: string };
}

const newKey = () => crypto.randomUUID();

export function newDraft(dayName: string): Draft {
  return { name: '', weeks: 8, plannedWorkouts: [{ key: newKey(), name: dayName, blocks: [] }] };
}

export function draftOf({ name, weeks, plannedWorkouts }: ProgramView): Draft {
  return {
    name,
    weeks,
    plannedWorkouts: plannedWorkouts.map((planned) => ({
      key: planned.id,
      id: planned.id,
      name: planned.name,
      blocks: planned.blocks.map(({ id, exerciseId, restSeconds, rule, stepG, values, targetId }) => ({
        key: id,
        id,
        exerciseId,
        restSeconds,
        rule,
        stepG,
        values,
        saved: { id: targetId, exerciseId, rule, values },
      })),
    })),
  };
}

// What is sent

/** Its numbers in a fixed order; the API gives them in another. */
function valuesOf(values: TargetValues): TargetValues {
  const { sets, weightG } = values;
  return values.kind === 'hold'
    ? { kind: values.kind, sets, seconds: values.seconds, weightG }
    : { kind: values.kind, sets, repsLow: values.repsLow, repsHigh: values.repsHigh, weightG };
}

/** What the API takes of a draft or a program. */
export function contentsOf({ name, weeks, plannedWorkouts }: ProgramInput): ProgramInput {
  return {
    name: name.trim(),
    weeks,
    plannedWorkouts: plannedWorkouts.map((planned) => ({
      ...(planned.id && { id: planned.id }),
      name: planned.name.trim(),
      blocks: planned.blocks.map(({ id, exerciseId, restSeconds, rule, stepG, values }) => ({
        ...(id && { id }),
        exerciseId,
        restSeconds,
        rule,
        stepG,
        values: valuesOf(values),
      })),
    })),
  };
}

/** Whether two programs ask for the same, whatever the ids of their parts. */
export function sameContents(a: ProgramInput, b: ProgramInput): boolean {
  const text = (program: ProgramInput) =>
    JSON.stringify(contentsOf(program), (key, value: unknown) => (key === 'id' ? undefined : value));
  return text(a) === text(b);
}

export function isChanged(draft: Draft, before: Draft): boolean {
  const text = (one: Draft) =>
    JSON.stringify([contentsOf(one), one.plannedWorkouts.map(({ key, blocks }) => [key, blocks.map((block) => block.key)])]);
  return text(draft) !== text(before);
}

// Sharing

const groupsOf = (draft: Draft) =>
  groupByTarget(
    draft.plannedWorkouts.flatMap(({ blocks }) => blocks),
    ({ saved }) => saved,
  );

/** The other blocks on the target of this one. */
function sharers(draft: Draft, { key }: DraftBlock): DraftBlock[] {
  const isIt = (block: DraftBlock) => block.key === key;
  return groupsOf(draft).find(({ blocks }) => blocks.some(isIt))?.blocks.filter((block) => !isIt(block)) ?? [];
}

export const sharesTarget = (draft: Draft, block: DraftBlock): boolean => sharers(draft, block).length > 0;

/** Another block on the target of this one, if there is any. */
export const sharerOf = (draft: Draft, block: DraftBlock): DraftBlock | undefined => sharers(draft, block)[0];

/** The names of the planned workouts, other than its own, that have a block on the same target. */
export function daysSharing(draft: Draft, block: DraftBlock): string[] {
  const others = new Set(sharers(draft, block).map(({ key }) => key));
  return draft.plannedWorkouts
    .filter(({ blocks }) => blocks.some(({ key }) => others.has(key)) && !blocks.some(({ key }) => key === block.key))
    .map(({ name }) => name);
}

/** The keys of blocks whose target is there more than once in their planned workout. */
export function duplicates(draft: Draft): Set<string> {
  const found = new Set<string>();
  const groups = groupsOf(draft);
  for (const { blocks } of draft.plannedWorkouts) {
    const own = new Set(blocks.map(({ key }) => key));
    for (const group of groups) {
      const here = group.blocks.filter(({ key }) => own.has(key));
      if (here.length > 1) here.forEach(({ key }) => found.add(key));
    }
  }
  return found;
}

/** Gives every block the weight and step of its target, or for the target of `leader` those of that block. */
function settle(draft: Draft, leader?: string): Draft {
  const leaders = new Map<string, DraftBlock>();
  for (const { keepers, blocks } of groupsOf(draft)) {
    const lead = blocks.find(({ key }) => key === leader) ?? keepers[0] ?? blocks[0];
    for (const { key } of blocks) leaders.set(key, lead);
  }
  const like = (block: DraftBlock) => likeOther(block, leaders.get(block.key)!);
  return {
    ...draft,
    plannedWorkouts: draft.plannedWorkouts.map((planned) => ({ ...planned, blocks: planned.blocks.map(like) })),
  };
}

// Changes

function changeWorkout(draft: Draft, key: string, change: (planned: DraftWorkout) => DraftWorkout): Draft {
  return {
    ...draft,
    plannedWorkouts: draft.plannedWorkouts.map((planned) => (planned.key === key ? change(planned) : planned)),
  };
}

function moved<T>(items: T[], from: number, to: number): T[] {
  const rest = items.toSpliced(from, 1);
  return rest.toSpliced(to, 0, items[from]);
}

export const addPlannedWorkout = (draft: Draft, name: string): Draft => ({
  ...draft,
  plannedWorkouts: [...draft.plannedWorkouts, { key: newKey(), name, blocks: [] }],
});

export function copyPlannedWorkout(draft: Draft, key: string, name: string): Draft {
  const at = draft.plannedWorkouts.findIndex((planned) => planned.key === key);
  const blocks = draft.plannedWorkouts[at].blocks.map(
    ({ id: _id, saved: _saved, ...block }): DraftBlock => ({ ...block, key: newKey() }),
  );
  return settle({
    ...draft,
    plannedWorkouts: draft.plannedWorkouts.toSpliced(at + 1, 0, { key: newKey(), name, blocks }),
  });
}

export const renamePlannedWorkout = (draft: Draft, key: string, name: string): Draft =>
  changeWorkout(draft, key, (planned) => ({ ...planned, name }));

export const removePlannedWorkout = (draft: Draft, key: string): Draft =>
  settle({ ...draft, plannedWorkouts: draft.plannedWorkouts.filter((planned) => planned.key !== key) });

export const movePlannedWorkout = (draft: Draft, from: number, to: number): Draft =>
  settle({ ...draft, plannedWorkouts: moved(draft.plannedWorkouts, from, to) });

/** A block for a picked exercise, with the usual target or what another block asks for already. */
export function newBlock(draft: Draft, { id: exerciseId, measure, defaultStepG }: ExerciseSummary): DraftBlock {
  const block: DraftBlock = {
    key: newKey(),
    exerciseId,
    restSeconds: DEFAULT_REST_SECONDS,
    rule: 'reps_then_weight',
    stepG: defaultStepG,
    values:
      measure === 'duration'
        ? { kind: 'hold', sets: 3, seconds: 30, weightG: null }
        : { kind: 'reps', sets: 3, repsLow: 8, repsHigh: 12, weightG: null },
  };
  // Tried in a planned workout of its own at the end; which one it goes to makes no difference.
  const tried: Draft = { ...draft, plannedWorkouts: [...draft.plannedWorkouts, { key: '', name: '', blocks: [block] }] };
  const other = sharerOf(tried, block);
  return other ? likeOther(block, other) : block;
}

/** The block with the weight and step of another. */
export const likeOther = (block: DraftBlock, { stepG, values }: DraftBlock): DraftBlock => ({
  ...block,
  stepG,
  values: { ...block.values, weightG: values.weightG },
});

/** The draft with this block in place of the one with its key, or else at the end of the workout; nothing else changes. */
export function withBlock(draft: Draft, workoutKey: string, block: DraftBlock): Draft {
  return changeWorkout(draft, workoutKey, (planned) => {
    const isThere = planned.blocks.some((other) => other.key === block.key);
    return {
      ...planned,
      blocks: isThere
        ? planned.blocks.map((other) => (other.key === block.key ? block : other))
        : [...planned.blocks, block],
    };
  });
}

/** Adds or changes a block. Its weight and step then hold for every block on its target. */
export const putBlock = (draft: Draft, workoutKey: string, block: DraftBlock): Draft =>
  settle(withBlock(draft, workoutKey, block), block.key);

export const removeBlock = (draft: Draft, key: string): Draft =>
  settle({
    ...draft,
    plannedWorkouts: draft.plannedWorkouts.map((planned) => ({
      ...planned,
      blocks: planned.blocks.filter((block) => block.key !== key),
    })),
  });

export const moveBlock = (draft: Draft, workoutKey: string, from: number, to: number): Draft =>
  settle(changeWorkout(draft, workoutKey, (planned) => ({ ...planned, blocks: moved(planned.blocks, from, to) })));
