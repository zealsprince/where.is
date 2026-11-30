ALTER TABLE `users` ADD `unsubscribeToken` text;--> statement-breakpoint
CREATE UNIQUE INDEX `users_unsubscribe_token_idx` ON `users` (`unsubscribeToken`);