DELETE FROM `notifications` WHERE `kind` = 'ping';--> statement-breakpoint
DROP INDEX IF EXISTS `pings_pinged_at_idx`;--> statement-breakpoint
DROP TABLE `pings`;
