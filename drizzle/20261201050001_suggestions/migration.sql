CREATE TABLE `suggestions` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`userId` integer NOT NULL,
	`place` text NOT NULL,
	`together` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`destinationId` integer,
	`createdAt` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`decidedAt` text,
	CONSTRAINT `fk_suggestions_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_suggestions_destinationId_destinations_id_fk` FOREIGN KEY (`destinationId`) REFERENCES `destinations`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE INDEX `suggestions_user_idx` ON `suggestions` (`userId`);