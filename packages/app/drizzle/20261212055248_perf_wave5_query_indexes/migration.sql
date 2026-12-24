DROP INDEX IF EXISTS `instrument_daily_market_prices_inst_date_idx`;--> statement-breakpoint
CREATE INDEX `instrument_daily_market_prices_inst_date_idx` ON `instrument_daily_market_prices` (`instrument_id`,"price_date" DESC,`quote_instrument_id`) WHERE "instrument_daily_market_prices"."deleted_at" IS NULL;
