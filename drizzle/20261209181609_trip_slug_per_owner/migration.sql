-- SQLite can't drop the inline UNIQUE on slug, so trips is rebuilt. With foreign keys on, DROP TABLE deletes every row
-- first and that cascades into every stop, leg, entry and photo, and the migration still succeeds. PRAGMA foreign_keys
-- can't be switched inside the transaction the migrator holds, so runMigrations turns it off before the migrator starts.
-- These two guards make the migration fail and roll back instead of taking the trips' children with it: one when
-- foreign keys are still on, one when the rebuild left a broken reference behind
CREATE TEMP TABLE `__rebuild_guard` (`ok` integer NOT NULL CHECK (`ok`));--> statement-breakpoint
INSERT INTO `__rebuild_guard` SELECT NOT `foreign_keys` FROM pragma_foreign_keys;--> statement-breakpoint
-- ownerId stays nullable as the ownership migration left it, so a database with trips and no owner yet still migrates
CREATE TABLE `__new_trips` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`ownerId` integer,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`summary` text,
	`startDate` text NOT NULL,
	`endDate` text,
	`visibility` text DEFAULT 'guests' NOT NULL,
	`ink` text,
	`stamp` text,
	`mode` text,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updatedAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT `fk_trips_ownerId_users_id_fk` FOREIGN KEY (`ownerId`) REFERENCES `users`(`id`)
);
--> statement-breakpoint
INSERT INTO `__new_trips`(`id`, `ownerId`, `slug`, `title`, `summary`, `startDate`, `endDate`, `visibility`, `ink`, `stamp`, `mode`, `createdAt`, `updatedAt`) SELECT `id`, `ownerId`, `slug`, `title`, `summary`, `startDate`, `endDate`, `visibility`, `ink`, `stamp`, `mode`, `createdAt`, `updatedAt` FROM `trips`;--> statement-breakpoint
-- The id counter carries over, so a deleted trip's id is never handed to a new one
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_trips';--> statement-breakpoint
INSERT INTO `sqlite_sequence` (`name`, `seq`) SELECT '__new_trips', `seq` FROM `sqlite_sequence` WHERE `name` = 'trips';--> statement-breakpoint
DROP TABLE `trips`;--> statement-breakpoint
ALTER TABLE `__new_trips` RENAME TO `trips`;--> statement-breakpoint
CREATE INDEX `trips_owner_idx` ON `trips` (`ownerId`);--> statement-breakpoint
CREATE UNIQUE INDEX `trips_owner_slug_idx` ON `trips` (`ownerId`,`slug`);--> statement-breakpoint
INSERT INTO `__rebuild_guard` SELECT NOT EXISTS (SELECT 1 FROM pragma_foreign_key_check);--> statement-breakpoint
DROP TABLE `__rebuild_guard`;
