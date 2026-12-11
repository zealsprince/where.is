CREATE TABLE `site_settings` (
	`id` integer PRIMARY KEY DEFAULT 1,
	`signUps` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE `login_tokens` ADD `signUp` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `signedUpAt` text;