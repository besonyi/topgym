CREATE TABLE "planned_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"planned_workout_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"rest_seconds" integer NOT NULL,
	"target_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "planned_workouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"name" text NOT NULL,
	"weeks" integer NOT NULL,
	"status" text DEFAULT 'inactive' NOT NULL,
	"week" integer DEFAULT 1 NOT NULL,
	"next_planned_workout_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "programs_status_known" CHECK ("programs"."status" in ('inactive', 'active', 'finished')),
	CONSTRAINT "programs_active_has_next" CHECK ("programs"."status" <> 'active' or "programs"."next_planned_workout_id" is not null),
	CONSTRAINT "programs_finished_has_no_next" CHECK ("programs"."status" <> 'finished' or "programs"."next_planned_workout_id" is null)
);
--> statement-breakpoint
CREATE TABLE "targets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"exercise_id" text NOT NULL,
	"rule" text NOT NULL,
	"step_g" integer NOT NULL,
	"values" jsonb NOT NULL,
	"miss_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "targets_rule_known" CHECK ("targets"."rule" in ('reps_then_weight', 'weight_every_time'))
);
--> statement-breakpoint
ALTER TABLE "planned_blocks" ADD CONSTRAINT "planned_blocks_planned_workout_id_planned_workouts_id_fk" FOREIGN KEY ("planned_workout_id") REFERENCES "public"."planned_workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_blocks" ADD CONSTRAINT "planned_blocks_target_id_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."targets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_workouts" ADD CONSTRAINT "planned_workouts_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_next_planned_workout_id_planned_workouts_id_fk" FOREIGN KEY ("next_planned_workout_id") REFERENCES "public"."planned_workouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "targets" ADD CONSTRAINT "targets_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "targets" ADD CONSTRAINT "targets_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "planned_blocks_planned_workout_id" ON "planned_blocks" USING btree ("planned_workout_id");--> statement-breakpoint
CREATE INDEX "planned_blocks_target_id" ON "planned_blocks" USING btree ("target_id");--> statement-breakpoint
CREATE INDEX "planned_workouts_program_id" ON "planned_workouts" USING btree ("program_id");--> statement-breakpoint
CREATE INDEX "programs_person_id" ON "programs" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "targets_program_id" ON "targets" USING btree ("program_id");