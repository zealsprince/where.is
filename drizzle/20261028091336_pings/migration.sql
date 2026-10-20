CREATE TABLE `pings` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`tripId` integer,
	`stopId` integer,
	`place` text NOT NULL,
	`country` text,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`note` text,
	`visibility` text DEFAULT 'guests' NOT NULL,
	`pingedAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT `fk_pings_tripId_trips_id_fk` FOREIGN KEY (`tripId`) REFERENCES `trips`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_pings_stopId_stops_id_fk` FOREIGN KEY (`stopId`) REFERENCES `stops`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`userId` integer NOT NULL,
	`kind` text NOT NULL,
	`tripId` integer,
	`refId` integer,
	`count` integer DEFAULT 1 NOT NULL,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`sentAt` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`lastError` text,
	`nextAttemptAt` text,
	CONSTRAINT `fk_notifications_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_notifications_tripId_trips_id_fk` FOREIGN KEY (`tripId`) REFERENCES `trips`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO `__new_notifications`(`id`, `userId`, `kind`, `tripId`, `refId`, `count`, `createdAt`, `sentAt`, `attempts`, `lastError`, `nextAttemptAt`) SELECT `id`, `userId`, `kind`, `tripId`, `refId`, `count`, `createdAt`, `sentAt`, `attempts`, `lastError`, `nextAttemptAt` FROM `notifications`;--> statement-breakpoint
DROP TABLE `notifications`;--> statement-breakpoint
ALTER TABLE `__new_notifications` RENAME TO `notifications`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `notifications_user_sent_idx` ON `notifications` (`userId`,`sentAt`);--> statement-breakpoint
CREATE INDEX `notifications_sent_next_idx` ON `notifications` (`sentAt`,`nextAttemptAt`);--> statement-breakpoint
CREATE INDEX `pings_pinged_at_idx` ON `pings` (`pingedAt`);