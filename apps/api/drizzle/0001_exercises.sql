CREATE TABLE "exercises" (
	"id" text PRIMARY KEY NOT NULL,
	"name_en" text NOT NULL,
	"name_ro" text,
	"aliases" text[] NOT NULL,
	"primary_muscles" text[] NOT NULL,
	"secondary_muscles" text[] NOT NULL,
	"equipment" text[] NOT NULL,
	"measure" text NOT NULL,
	"takes_added_weight" boolean NOT NULL,
	"weight_is_assistance" boolean NOT NULL,
	"default_step_g" integer NOT NULL,
	CONSTRAINT "exercises_measure_known" CHECK ("exercises"."measure" in ('weight_reps', 'bodyweight_reps', 'duration', 'distance_time'))
);
