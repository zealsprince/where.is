CREATE TABLE `legs` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`tripId` integer NOT NULL,
	`segment` text NOT NULL,
	`stopId` integer,
	`position` integer NOT NULL,
	`fromName` text NOT NULL,
	`fromLat` real NOT NULL,
	`fromLng` real NOT NULL,
	`toName` text NOT NULL,
	`toLat` real NOT NULL,
	`toLng` real NOT NULL,
	`mode` text,
	`date` text,
	`label` text,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT `fk_legs_tripId_trips_id_fk` FOREIGN KEY (`tripId`) REFERENCES `trips`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_legs_stopId_stops_id_fk` FOREIGN KEY (`stopId`) REFERENCES `stops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `stops` ADD `base` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `legs_trip_segment_idx` ON `legs` (`tripId`,`segment`,`position`);