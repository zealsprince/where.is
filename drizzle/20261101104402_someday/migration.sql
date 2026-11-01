CREATE TABLE `destinations` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`name` text NOT NULL,
	`country` text,
	`lat` real,
	`lng` real,
	`note` text,
	`visibility` text DEFAULT 'public' NOT NULL,
	`tripId` integer,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updatedAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT `fk_destinations_tripId_trips_id_fk` FOREIGN KEY (`tripId`) REFERENCES `trips`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `destinationId` integer REFERENCES destinations(id) ON DELETE CASCADE;--> statement-breakpoint
CREATE UNIQUE INDEX `subscriptions_user_destination_idx` ON `subscriptions` (`userId`,`destinationId`);