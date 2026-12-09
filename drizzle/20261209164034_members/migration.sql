CREATE TABLE `trip_members` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`tripId` integer NOT NULL,
	`userId` integer NOT NULL,
	`kind` text DEFAULT 'companion' NOT NULL,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT `fk_trip_members_tripId_trips_id_fk` FOREIGN KEY (`tripId`) REFERENCES `trips`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_trip_members_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `addedBy` integer REFERENCES users(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `photos` ADD `addedBy` integer REFERENCES users(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `trip_members_trip_user_idx` ON `trip_members` (`tripId`,`userId`);--> statement-breakpoint
CREATE INDEX `trip_members_user_idx` ON `trip_members` (`userId`);
