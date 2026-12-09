ALTER TABLE "users" ADD COLUMN "handle" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "space" text;--> statement-breakpoint
CREATE UNIQUE INDEX "users_handle_idx" ON "users" ("handle");