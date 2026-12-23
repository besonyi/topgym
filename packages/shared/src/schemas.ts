import { z } from 'zod';
import type { Outcome, SetRule, TargetValues } from './rules';

export const LANGUAGES = ['en', 'ro'] as const;
export const languageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof languageSchema>;

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_.-]{3,30}$/);

/**
 * Passwords are measured as they are hashed, in NFKC, so that a letter typed as two code points
 * counts once. Normalising is quadratic on long runs of combining marks, so it sits behind a pipe:
 * `max` alone does not stop Zod running what is chained after it, a failed pipe does.
 */
const passwordText = z.string().max(1000).pipe(z.string().normalize('NFKC'));

export const passwordSchema = passwordText.pipe(z.string().min(10).max(200));

/** A password someone claims to have: any length that could be one. */
const givenPassword = passwordText.pipe(z.string().max(200));

/**
 * Looser than the rules for creating an account: a username or password that could never have
 * been set is simply wrong, and answered like any other wrong one. The limits only bound the work.
 */
export const signInSchema = z.object({
  username: z.string().trim().toLowerCase().max(200),
  password: givenPassword,
});
export type SignInInput = z.infer<typeof signInSchema>;

export const updateMeSchema = z.object({ language: languageSchema });
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

export const changePasswordSchema = z
  .object({ current: givenPassword, next: passwordSchema })
  .refine((input) => input.next !== input.current, { path: ['next'] });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** The signed-in person as the API describes them: the answer of sign-in, GET and PATCH /me. */
export interface Person {
  id: string;
  username: string;
  language: Language;
  isAdmin: boolean;
  mustChangePassword: boolean;
}

export const createPersonSchema = z.object({ username: usernameSchema });
export type CreatePersonInput = z.infer<typeof createPersonSchema>;

export const updatePersonSchema = z.object({ disabled: z.boolean() });
export type UpdatePersonInput = z.infer<typeof updatePersonSchema>;

/** An account as the admin sees it; nothing about the person's training. */
export interface AdminPerson {
  id: string;
  username: string;
  disabled: boolean;
  mustChangePassword: boolean;
}

export interface PeopleList {
  people: AdminPerson[];
}

/** The answer of creating a person or resetting their password; the only time it can be read. */
export interface TemporaryPassword {
  temporaryPassword: string;
}

export const SET_RULES = ['reps_then_weight', 'weight_every_time'] as const satisfies readonly SetRule[];

/** What a person may type into a target. The rules may take a target past these. */
export const TARGET_LIMITS = {
  sets: { min: 1, max: 20 },
  repsLow: { min: 1, max: 100 },
  repsHigh: { min: 1, max: 100 },
  seconds: { min: 5, max: 3600 },
  weightG: { min: 0, max: 1_000_000 },
} as const;
export type TargetNumber = keyof typeof TARGET_LIMITS;

const limited = (name: TargetNumber) => z.int().min(TARGET_LIMITS[name].min).max(TARGET_LIMITS[name].max);

/** `number` gives the schema of each number of a target. */
const targetValues = (number: (name: TargetNumber) => z.ZodInt) =>
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('reps'),
      sets: number('sets'),
      repsLow: number('repsLow'),
      repsHigh: number('repsHigh'),
      weightG: number('weightG').nullable(),
    }),
    z.object({
      kind: z.literal('hold'),
      sets: number('sets'),
      seconds: number('seconds'),
      weightG: number('weightG').nullable(),
    }),
  ]);

/** What a program and its parts are held to, beside the numbers of its targets. */
export const PROGRAM_LIMITS = {
  /** Of a program and of a planned workout. */
  nameLength: { min: 1, max: 60 },
  weeks: { min: 1, max: 52 },
  plannedWorkouts: { min: 1, max: 14 },
  blocks: { min: 1, max: 20 },
  restSeconds: { min: 0, max: 600 },
  stepG: { min: 0, max: 50_000 },
} as const;

const within = <Schema extends { min(value: number): Schema; max(value: number): Schema }>(
  schema: Schema,
  name: keyof typeof PROGRAM_LIMITS,
): Schema => schema.min(PROGRAM_LIMITS[name].min).max(PROGRAM_LIMITS[name].max);

/** No control characters; PostgreSQL cannot store all of them. */
const nameSchema = within(z.string().trim(), 'nameLength').regex(/^\P{Cc}*$/u);

export const exerciseIdSchema = z.string().max(100).regex(/^[a-z0-9-]+$/);

const plannedBlock = (values: ReturnType<typeof targetValues>) =>
  z
    .object({
      id: z.uuid().toLowerCase().optional(),
      exerciseId: exerciseIdSchema,
      restSeconds: within(z.int(), 'restSeconds'),
      rule: z.enum(SET_RULES),
      stepG: within(z.int(), 'stepG'),
      values,
    })
    .refine(({ rule, values }) => {
      if (values.kind === 'hold') return rule === 'reps_then_weight';
      return rule === 'weight_every_time' ? values.repsLow === values.repsHigh : values.repsLow <= values.repsHigh;
    });

const programShape = (values: ReturnType<typeof targetValues>) => ({
  name: nameSchema,
  weeks: within(z.int(), 'weeks'),
  plannedWorkouts: within(
    z.array(
      z.object({
        id: z.uuid().toLowerCase().optional(),
        name: nameSchema,
        blocks: within(z.array(plannedBlock(values)), 'blocks'),
      }),
    ),
    'plannedWorkouts',
  ),
});

/** What a person enters for a program. */
export const programInputSchema = z.object(programShape(targetValues(limited)));
export type ProgramInput = z.infer<typeof programInputSchema>;
export type PlannedBlockInput = ProgramInput['plannedWorkouts'][number]['blocks'][number];

/** A new program. The phone makes the id, so that a retry cannot create it twice. */
export const newProgramSchema = programInputSchema.extend({ id: z.uuid().toLowerCase() });
export type NewProgramInput = z.infer<typeof newProgramSchema>;

/**
 * A changed program, with the version it was based on. Its target numbers are not held to
 * TARGET_LIMITS here: one that the rules took past a limit has to come back unchanged, and only
 * the API knows which those are.
 */
export const programUpdateSchema = z.object({
  ...programShape(targetValues(() => z.int())),
  version: z.int(),
});
export type ProgramUpdate = z.infer<typeof programUpdateSchema>;

/**
 * The planned workout to skip, and the week it is next in: what the person sees, so that a repeated
 * request skips once. In a program of one planned workout only the week tells the two apart.
 */
export const skipSchema = z.object({
  plannedWorkoutId: z.uuid().toLowerCase(),
  week: z.int().min(1),
});
export type SkipInput = z.infer<typeof skipSchema>;

export const PROGRAM_STATUSES = ['inactive', 'active', 'finished'] as const;
export type ProgramStatus = (typeof PROGRAM_STATUSES)[number];

/** A block with the current values of its target. */
export interface PlannedBlockView extends PlannedBlockInput {
  id: string;
  /** The same on every block that shares the target. */
  targetId: string;
  missCount: number;
}

export interface PlannedWorkoutView {
  id: string;
  name: string;
  blocks: PlannedBlockView[];
}

export interface ProgramView extends ProgramInput {
  id: string;
  /** Raised by every change to the program or one of its targets; a PUT sends it back. */
  version: number;
  status: ProgramStatus;
  week: number;
  /** Null until the program is first activated, and once it is finished. */
  nextPlannedWorkoutId: string | null;
  plannedWorkouts: PlannedWorkoutView[];
}

export interface ProgramList {
  programs: ProgramView[];
}

/** The rest of a block that no program gave one. */
export const DEFAULT_REST_SECONDS = 90;

/** Without a program, a one-off workout. */
export const startWorkoutSchema = z.object({ programId: z.uuid().toLowerCase().optional() });
export type StartWorkoutInput = z.infer<typeof startWorkoutSchema>;

/** What a person may log for a set. */
export const SET_LIMITS = {
  reps: { min: 0, max: 1000 },
  seconds: { min: 0, max: 36_000 },
  weightG: { min: 0, max: 1_000_000 },
} as const;
export const MAX_SETS_PER_BLOCK = 50;
export const MAX_BLOCKS_PER_WORKOUT = 50;

const logged = (name: keyof typeof SET_LIMITS) =>
  z.int().min(SET_LIMITS[name].min).max(SET_LIMITS[name].max).nullable();

/** A set as it was done. Which of the numbers it has follows from how its exercise is measured. */
export const setInputSchema = z.object({
  blockId: z.uuid().toLowerCase(),
  /** What the phone was showing, so that a set is never saved for an exercise swapped in since. */
  exerciseId: exerciseIdSchema,
  /** Its place among the sets of the block; sets with the same one follow in the order they were logged. */
  position: z.int().min(0).max(999),
  reps: logged('reps'),
  seconds: logged('seconds'),
  weightG: logged('weightG'),
  warmUp: z.boolean(),
});
export type SetInput = z.infer<typeof setInputSchema>;

/** The place of a block in its workout, from 0; past the end means last. */
const positionSchema = z.int().min(0);

/** The phone makes the id, so that a retry cannot add a block twice. */
export const addBlockSchema = z.object({
  id: z.uuid().toLowerCase(),
  exerciseId: exerciseIdSchema,
  position: positionSchema,
});
export type AddBlockInput = z.infer<typeof addBlockSchema>;

export const moveBlockSchema = z.object({ position: positionSchema });
export type MoveBlockInput = z.infer<typeof moveBlockSchema>;

/** `permanent` changes the program too. */
export const swapSchema = z.object({ exerciseId: exerciseIdSchema, permanent: z.boolean() });
export type SwapInput = z.infer<typeof swapSchema>;

export interface SetView {
  id: string;
  position: number;
  reps: number | null;
  seconds: number | null;
  weightG: number | null;
  warmUp: boolean;
  loggedAt: string;
}

/** A block as the list of finished workouts has it. */
export interface ListedBlock {
  id: string;
  exerciseId: string;
  restSeconds: number;
  /** Whether today's exercise is another than the block came with. */
  swapped: boolean;
  /**
   * As it was when the workout started, or as a correction of an earlier workout made it since.
   * Null on a swapped or added block.
   */
  target: TargetValues | null;
  /** The weight step of that target, 0 if it goes up by reps only; null without a target. */
  stepG: number | null;
  sets: SetView[];
}

export interface WorkoutBlockView extends ListedBlock {
  /** The working sets of this exercise in the latest workout finished before this one that has any. */
  lastSets: SetView[];
}

/** A workout as the list of finished workouts has it. */
export interface ListedWorkout {
  id: string;
  /** That of the planned workout; empty for a one-off workout. */
  name: string;
  programId: string | null;
  startedAt: string;
  finishedAt: string | null;
  blocks: ListedBlock[];
}

export interface WorkoutView extends ListedWorkout {
  blocks: WorkoutBlockView[];
}

/** What finishing a workout did to the target of one block, or what a correction made of that since. */
export interface TargetChange {
  exerciseId: string;
  /** `none` if there was no result, or the target was changed by hand during the workout. */
  outcome: Outcome;
  dropped: boolean;
  before: TargetValues;
  after: TargetValues;
  /** The misses in a row with this workout; at a drop, those that led to it. */
  misses: number;
  rule: SetRule;
}

/** The answer of finishing a workout, the first time and every time after. */
export interface FinishSummary {
  workout: WorkoutView;
  /** In block order. Swapped and added blocks have none. */
  changes: TargetChange[];
}

/** `before` is the `finishedAt` of the last workout already shown. */
export const workoutListSchema = z.object({
  before: z.iso.datetime().pipe(z.coerce.date<string>().min(new Date(0))).optional(),
});

export const WORKOUTS_PER_PAGE = 20;

/** A page of finished workouts, newest first; one that is not full is the last. */
export interface WorkoutList {
  workouts: ListedWorkout[];
}

/** The working sets of one exercise in one finished workout; there is always at least one. */
export interface ExerciseHistoryEntry {
  workoutId: string;
  finishedAt: string;
  sets: SetView[];
}

export interface ExerciseHistory {
  /** Newest first. */
  entries: ExerciseHistoryEntry[];
}
