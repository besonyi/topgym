import { LANGUAGES, MEASURES } from '@topgym/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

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

/** Every table, for emptying the test database. */
export const allTables = [signIns, people, exercises];
