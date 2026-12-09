ALTER TABLE "trips" DROP CONSTRAINT "trips_slug_key";--> statement-breakpoint
CREATE UNIQUE INDEX "trips_owner_slug_idx" ON "trips" ("ownerId","slug");