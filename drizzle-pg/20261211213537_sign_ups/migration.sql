CREATE TABLE "site_settings" (
	"id" integer PRIMARY KEY DEFAULT 1,
	"signUps" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "login_tokens" ADD COLUMN "signUp" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "signedUpAt" text;