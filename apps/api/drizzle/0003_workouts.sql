CREATE TABLE "workout_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workout_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"rest_seconds" integer NOT NULL,
	"exercise_id" text NOT NULL,
	"original_exercise_id" text NOT NULL,
	"planned_block_id" uuid,
	"target_id" uuid,
	"target_snapshot" jsonb
);
--> statement-breakpoint
CREATE TABLE "workout_sets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workout_block_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"reps" integer,
	"seconds" integer,
	"weight_g" integer,
	"warm_up" boolean NOT NULL,
	"logged_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"program_id" uuid,
	"planned_workout_id" uuid,
	"name" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "workout_blocks" ADD CONSTRAINT "workout_blocks_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_blocks" ADD CONSTRAINT "workout_blocks_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_blocks" ADD CONSTRAINT "workout_blocks_original_exercise_id_exercises_id_fk" FOREIGN KEY ("original_exercise_id") REFERENCES "public"."exercises"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_blocks" ADD CONSTRAINT "workout_blocks_planned_block_id_planned_blocks_id_fk" FOREIGN KEY ("planned_block_id") REFERENCES "public"."planned_blocks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_blocks" ADD CONSTRAINT "workout_blocks_target_id_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."targets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_sets" ADD CONSTRAINT "workout_sets_workout_block_id_workout_blocks_id_fk" FOREIGN KEY ("workout_block_id") REFERENCES "public"."workout_blocks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_planned_workout_id_planned_workouts_id_fk" FOREIGN KEY ("planned_workout_id") REFERENCES "public"."planned_workouts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workout_blocks_workout_id" ON "workout_blocks" USING btree ("workout_id");--> statement-breakpoint
CREATE INDEX "workout_blocks_planned_block_id" ON "workout_blocks" USING btree ("planned_block_id");--> statement-breakpoint
CREATE INDEX "workout_blocks_target_id" ON "workout_blocks" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "workout_sets_workout_block_id" ON "workout_sets" USING btree ("workout_block_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workouts_one_in_progress" ON "workouts" USING btree ("person_id") WHERE "workouts"."finished_at" is null;--> statement-breakpoint
CREATE INDEX "workouts_person_id_finished_at" ON "workouts" USING btree ("person_id","finished_at");--> statement-breakpoint
CREATE INDEX "workouts_program_id" ON "workouts" USING btree ("program_id");--> statement-breakpoint
CREATE INDEX "workouts_planned_workout_id" ON "workouts" USING btree ("planned_workout_id");