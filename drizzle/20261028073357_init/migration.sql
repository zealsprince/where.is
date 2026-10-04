CREATE TABLE `stops` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`tripId` integer NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`country` text,
	`lat` real,
	`lng` real,
	`arriveOn` text,
	`departOn` text,
	`note` text,
	CONSTRAINT `fk_stops_tripId_trips_id_fk` FOREIGN KEY (`tripId`) REFERENCES `trips`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `trips` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`slug` text NOT NULL UNIQUE,
	`title` text NOT NULL,
	`summary` text,
	`startDate` text NOT NULL,
	`endDate` text,
	`visibility` text DEFAULT 'guests' NOT NULL,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updatedAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `stops_trip_position_idx` ON `stops` (`tripId`,`position`);