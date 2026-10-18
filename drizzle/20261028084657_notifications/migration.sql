CREATE TABLE `notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`userId` integer NOT NULL,
	`kind` text NOT NULL,
	`tripId` integer NOT NULL,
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
CREATE TABLE `subscriptions` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`userId` integer NOT NULL,
	`tripId` integer,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	CONSTRAINT `fk_subscriptions_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_subscriptions_tripId_trips_id_fk` FOREIGN KEY (`tripId`) REFERENCES `trips`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `notifications_user_sent_idx` ON `notifications` (`userId`,`sentAt`);--> statement-breakpoint
CREATE INDEX `notifications_sent_next_idx` ON `notifications` (`sentAt`,`nextAttemptAt`);--> statement-breakpoint
CREATE UNIQUE INDEX `subscriptions_user_trip_idx` ON `subscriptions` (`userId`,`tripId`);