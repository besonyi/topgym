CREATE TABLE "target_changes" (
	"workout_block_id" uuid PRIMARY KEY NOT NULL,
	"target_id" uuid,
	"outcome" text NOT NULL,
	"dropped" boolean NOT NULL,
	"before" jsonb NOT NULL,
	"after" jsonb NOT NULL,
	CONSTRAINT "target_changes_outcome_known" CHECK ("target_changes"."outcome" in ('hit', 'hold', 'miss', 'none'))
);
--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "program_week" integer;--> statement-breakpoint
ALTER TABLE "target_changes" ADD CONSTRAINT "target_changes_workout_block_id_workout_blocks_id_fk" FOREIGN KEY ("workout_block_id") REFERENCES "public"."workout_blocks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "target_changes" ADD CONSTRAINT "target_changes_target_id_targets_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."targets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "target_changes_target_id" ON "target_changes" USING btree ("target_id");