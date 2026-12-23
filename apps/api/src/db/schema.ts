import { LANGUAGES, MEASURES, PROGRAM_STATUSES, SET_RULES, type TargetValues } from '@topgym/shared';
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

/** Every table, for emptying the test database. */
export const allTables = [signIns, people, exercises, programs, plannedWorkouts, targets, plannedBlocks];
