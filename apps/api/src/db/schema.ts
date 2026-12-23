import {
  LANGUAGES,
  MEASURES,
  OUTCOMES,
  PROGRAM_STATUSES,
  SET_RULES,
  type TargetState,
  type TargetValues,
} from '@topgym/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

const instant = (name: string) => timestamp(name, { withTimezone: true });

export const people = pgTable(
  'people',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    username: text('username').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    language: text('language', { enum: LANGUAGES }).notNull().default('en'),
    isAdmin: boolean('is_admin').notNull().default(false),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    disabledAt: instant('disabled_at'),
  },
  (table) => [
    check('people_username_lower_case', sql`${table.username} = lower(${table.username})`),
    check('people_language_known', sql`${table.language} in ('en', 'ro')`),
  ],
);

export const signIns = pgTable(
  'sign_ins',
  {
    /** SHA-256 of the cookie's token; the token itself is never stored. */
    tokenHash: text('token_hash').primaryKey(),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    expiresAt: instant('expires_at').notNull(),
  },
  (table) => [index('sign_ins_person_id').on(table.personId)],
);

/** The fixed exercise list; the API fills it from its data files when it starts. */
export const exercises = pgTable(
  'exercises',
  {
    /** MoveKit's slug. */
    id: text('id').primaryKey(),
    nameEn: text('name_en').notNull(),
    nameRo: text('name_ro'),
    aliases: text('aliases').array().notNull(),
    primaryMuscles: text('primary_muscles').array().notNull(),
    secondaryMuscles: text('secondary_muscles').array().notNull(),
    equipment: text('equipment').array().notNull(),
    measure: text('measure', { enum: MEASURES }).notNull(),
    takesAddedWeight: boolean('takes_added_weight').notNull(),
    weightIsAssistance: boolean('weight_is_assistance').notNull(),
    defaultStepG: integer('default_step_g').notNull(),
  },
  (table) => [
    check(
      'exercises_measure_known',
      sql`${table.measure} in ('weight_reps', 'bodyweight_reps', 'duration', 'distance_time')`,
    ),
  ],
);

export const programs = pgTable(
  'programs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    weeks: integer('weeks').notNull(),
    status: text('status', { enum: PROGRAM_STATUSES }).notNull().default('inactive'),
    week: integer('week').notNull().default(1),
    /** Null until the program is first activated, and once it is finished. */
    nextPlannedWorkoutId: uuid('next_planned_workout_id').references((): AnyPgColumn => plannedWorkouts.id),
    /** Raised by every change to the program or one of its targets. */
    version: integer('version').notNull().default(1),
  },
  (table) => [
    index('programs_person_id').on(table.personId),
    check('programs_status_known', sql`${table.status} in ('inactive', 'active', 'finished')`),
    check('programs_active_has_next', sql`${table.status} <> 'active' or ${table.nextPlannedWorkoutId} is not null`),
    check('programs_finished_has_no_next', sql`${table.status} <> 'finished' or ${table.nextPlannedWorkoutId} is null`),
  ],
);

export const plannedWorkouts = pgTable(
  'planned_workouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    name: text('name').notNull(),
  },
  (table) => [index('planned_workouts_program_id').on(table.programId)],
);

/** Shared by every block of the program with the same exercise, rule, sets and reps or seconds. */
export const targets = pgTable(
  'targets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercises.id),
    rule: text('rule', { enum: SET_RULES }).notNull(),
    stepG: integer('step_g').notNull(),
    values: jsonb('values').$type<TargetValues>().notNull(),
    missCount: integer('miss_count').notNull().default(0),
  },
  (table) => [
    index('targets_program_id').on(table.programId),
    check('targets_rule_known', sql`${table.rule} in ('reps_then_weight', 'weight_every_time')`),
  ],
);

/** The exercise of a block is that of its target. */
export const plannedBlocks = pgTable(
  'planned_blocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    plannedWorkoutId: uuid('planned_workout_id')
      .notNull()
      .references(() => plannedWorkouts.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    restSeconds: integer('rest_seconds').notNull(),
    targetId: uuid('target_id')
      .notNull()
      .references(() => targets.id),
  },
  (table) => [
    index('planned_blocks_planned_workout_id').on(table.plannedWorkoutId),
    index('planned_blocks_target_id').on(table.targetId),
  ],
);

/**
 * What a person did, copied from the planned workout it came from. The references into the program
 * only say where that was: they become null when it is gone, and the copies stay.
 */
export const workouts = pgTable(
  'workouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    programId: uuid('program_id').references(() => programs.id, { onDelete: 'set null' }),
    plannedWorkoutId: uuid('planned_workout_id').references(() => plannedWorkouts.id, { onDelete: 'set null' }),
    /** The week its program was in when it started. Null for a one-off workout. */
    programWeek: integer('program_week'),
    /** Empty for a one-off workout. */
    name: text('name').notNull(),
    startedAt: instant('started_at').notNull(),
    finishedAt: instant('finished_at'),
  },
  (table) => [
    uniqueIndex('workouts_one_in_progress').on(table.personId).where(sql`${table.finishedAt} is null`),
    index('workouts_person_id_finished_at').on(table.personId, table.finishedAt),
    index('workouts_program_id').on(table.programId),
    index('workouts_planned_workout_id').on(table.plannedWorkoutId),
  ],
);

export const workoutBlocks = pgTable(
  'workout_blocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workoutId: uuid('workout_id')
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    restSeconds: integer('rest_seconds').notNull(),
    exerciseId: text('exercise_id')
      .notNull()
      .references(() => exercises.id),
    /** What the target and its snapshot are for. While the block is swapped, exercise_id differs. */
    originalExerciseId: text('original_exercise_id')
      .notNull()
      .references(() => exercises.id),
    plannedBlockId: uuid('planned_block_id').references(() => plannedBlocks.id, { onDelete: 'set null' }),
    targetId: uuid('target_id').references(() => targets.id, { onDelete: 'set null' }),
    /**
     * The target as it was copied, kept in step with corrections of earlier workouts. Null exactly
     * on a block that never came from a planned block.
     */
    targetSnapshot: jsonb('target_snapshot').$type<TargetState>(),
  },
  (table) => [
    index('workout_blocks_workout_id').on(table.workoutId),
    index('workout_blocks_planned_block_id').on(table.plannedBlockId),
    index('workout_blocks_target_id').on(table.targetId),
  ],
);

export const workoutSets = pgTable(
  'workout_sets',
  {
    /** Made by the phone, so that a retry cannot save a set twice. */
    id: uuid('id').primaryKey(),
    workoutBlockId: uuid('workout_block_id')
      .notNull()
      .references(() => workoutBlocks.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    reps: integer('reps'),
    seconds: integer('seconds'),
    weightG: integer('weight_g'),
    warmUp: boolean('warm_up').notNull(),
    loggedAt: instant('logged_at').notNull(),
  },
  (table) => [index('workout_sets_workout_block_id').on(table.workoutBlockId)],
);

/**
 * What a finished workout did to a target, one row per target it could have changed. `before` and
 * `after` are the whole target, so that a correction can judge the workout again.
 */
export const targetChanges = pgTable(
  'target_changes',
  {
    workoutBlockId: uuid('workout_block_id')
      .primaryKey()
      .references(() => workoutBlocks.id, { onDelete: 'cascade' }),
    targetId: uuid('target_id').references(() => targets.id, { onDelete: 'set null' }),
    outcome: text('outcome', { enum: OUTCOMES }).notNull(),
    dropped: boolean('dropped').notNull(),
    before: jsonb('before').$type<TargetState>().notNull(),
    after: jsonb('after').$type<TargetState>().notNull(),
  },
  (table) => [
    index('target_changes_target_id').on(table.targetId),
    check('target_changes_outcome_known', sql`${table.outcome} in ('hit', 'hold', 'miss', 'none')`),
  ],
);

/** Every table, for emptying the test database. */
export const allTables = [
  signIns,
  people,
  exercises,
  programs,
  plannedWorkouts,
  targets,
  plannedBlocks,
  workouts,
  workoutBlocks,
  workoutSets,
  targetChanges,
];
