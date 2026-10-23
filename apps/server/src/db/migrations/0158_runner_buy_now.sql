-- Which of the Runner's lots were taken off the auction by a buy-now (the Tideline Market,
-- 2026-10-17).
--
-- The holder of the Tideline may take one lot a game day at its opening price before the visit
-- closes. The lot's result row is written there and then, so the close never settles it again,
-- and this flag is how the once-a-day rule counts what was already bought: one row per buy, on the
-- day the Runner was standing. Zero on every row before this, which were all closed by bidding.
ALTER TABLE vendor_lot_results ADD COLUMN bought_now INTEGER NOT NULL DEFAULT 0;
