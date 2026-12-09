ALTER TABLE `subscriptions` ADD `spaceId` integer REFERENCES users(id) ON DELETE CASCADE;--> statement-breakpoint
-- Following everything was only ever my space until now. On a database with no owner yet this touches nothing, and
-- ensureOwner hands anything left over to the owner when the site boots
UPDATE `subscriptions` SET `spaceId` = (SELECT `id` FROM `users` WHERE `role` = 'owner' ORDER BY `id` LIMIT 1) WHERE `tripId` IS NULL AND `destinationId` IS NULL;