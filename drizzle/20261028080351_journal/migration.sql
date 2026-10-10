CREATE TABLE `journal_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`tripId` integer NOT NULL,
	`stopId` integer,
	`date` text NOT NULL,
	`title` text,
	`body` text NOT NULL,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updatedAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT `fk_journal_entries_tripId_trips_id_fk` FOREIGN KEY (`tripId`) REFERENCES `trips`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_journal_entries_stopId_stops_id_fk` FOREIGN KEY (`stopId`) REFERENCES `stops`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `journal_entries_trip_date_idx` ON `journal_entries` (`tripId`,`date`);