CREATE TABLE `guests` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`ownerId` integer NOT NULL,
	`guestId` integer NOT NULL,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT `fk_guests_ownerId_users_id_fk` FOREIGN KEY (`ownerId`) REFERENCES `users`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_guests_guestId_users_id_fk` FOREIGN KEY (`guestId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
-- Nullable in the database on purpose. A NOT NULL column can't be added to a table that has rows, and the rebuild
-- that would get around it drops the table, which cascades into every stop, photo and entry. schema.sqlite.ts says why
ALTER TABLE `access_requests` ADD `ownerId` integer REFERENCES users(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE `destinations` ADD `ownerId` integer REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `homes` ADD `ownerId` integer REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `suggestions` ADD `ownerId` integer REFERENCES users(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE `trips` ADD `ownerId` integer REFERENCES users(id);--> statement-breakpoint
-- Until now everything was the one owner's. On a database with no owner yet these touch nothing, and ensureOwner
-- hands anything left over to the owner when the site boots
UPDATE `trips` SET `ownerId` = (SELECT `id` FROM `users` WHERE `role` = 'owner' ORDER BY `id` LIMIT 1);--> statement-breakpoint
UPDATE `destinations` SET `ownerId` = (SELECT `id` FROM `users` WHERE `role` = 'owner' ORDER BY `id` LIMIT 1);--> statement-breakpoint
UPDATE `homes` SET `ownerId` = (SELECT `id` FROM `users` WHERE `role` = 'owner' ORDER BY `id` LIMIT 1);--> statement-breakpoint
UPDATE `access_requests` SET `ownerId` = (SELECT `id` FROM `users` WHERE `role` = 'owner' ORDER BY `id` LIMIT 1);--> statement-breakpoint
UPDATE `suggestions` SET `ownerId` = (SELECT `id` FROM `users` WHERE `role` = 'owner' ORDER BY `id` LIMIT 1);--> statement-breakpoint
-- Every guest so far was a guest of the one owner
INSERT INTO `guests` (`ownerId`, `guestId`)
SELECT `owner`.`id`, `guest`.`id` FROM `users` AS `owner` JOIN `users` AS `guest` ON `guest`.`role` = 'guest' WHERE `owner`.`role` = 'owner';--> statement-breakpoint
DROP INDEX IF EXISTS `access_requests_email_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `access_requests_owner_email_idx` ON `access_requests` (`ownerId`,`email`);--> statement-breakpoint
CREATE INDEX `destinations_owner_idx` ON `destinations` (`ownerId`);--> statement-breakpoint
CREATE UNIQUE INDEX `guests_owner_guest_idx` ON `guests` (`ownerId`,`guestId`);--> statement-breakpoint
CREATE INDEX `guests_guest_idx` ON `guests` (`guestId`);--> statement-breakpoint
CREATE INDEX `homes_owner_idx` ON `homes` (`ownerId`);--> statement-breakpoint
CREATE INDEX `suggestions_owner_idx` ON `suggestions` (`ownerId`);--> statement-breakpoint
CREATE INDEX `trips_owner_idx` ON `trips` (`ownerId`);
