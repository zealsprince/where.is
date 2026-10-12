CREATE TABLE `photos` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`tripId` integer NOT NULL,
	`stopId` integer,
	`position` integer NOT NULL,
	`caption` text,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`takenAt` text,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT `fk_photos_tripId_trips_id_fk` FOREIGN KEY (`tripId`) REFERENCES `trips`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_photos_stopId_stops_id_fk` FOREIGN KEY (`stopId`) REFERENCES `stops`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `photos_trip_position_idx` ON `photos` (`tripId`,`position`);