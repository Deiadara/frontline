-- The Bounty Wall's premium (2026-10-06), frozen on the run at launch (batch A10, 2026-10-22).
--
-- The launch set `goldenPercent` on the mission and the return scaled the spoils by it, but the
-- figure had no column and was dropped on the way in, so a golden job paid what a plain one did.
-- Null on every run that was not golden.
ALTER TABLE missions ADD COLUMN golden_percent INTEGER;
