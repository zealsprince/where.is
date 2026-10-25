CREATE TABLE `day_trip_pins` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`dayTripId` integer NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`note` text,
	CONSTRAINT `fk_day_trip_pins_dayTripId_day_trips_id_fk` FOREIGN KEY (`dayTripId`) REFERENCES `day_trips`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `day_trips` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`stopId` integer NOT NULL,
	`position` integer NOT NULL,
	`title` text NOT NULL,
	`date` text,
	`note` text,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT `fk_day_trips_stopId_stops_id_fk` FOREIGN KEY (`stopId`) REFERENCES `stops`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `day_trip_pins_day_trip_position_idx` ON `day_trip_pins` (`dayTripId`,`position`);--> statement-breakpoint
CREATE INDEX `day_trips_stop_position_idx` ON `day_trips` (`stopId`,`position`);