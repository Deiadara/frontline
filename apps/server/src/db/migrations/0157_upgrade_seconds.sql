-- The clock a location's running upgrade was given (Crane Site, 2026-10-17).
--
-- Crane Site takes a share off every location upgrade's clock, and the start of a running upgrade
-- was derived from its end less the clock the level always takes. With a held place moving that
-- clock, a crew losing or taking Crane Site mid-job would see the start, the progress bar and the
-- cancel window move. The clock is kept on the row now. Null on every row before this, and with
-- nothing under way, which derives the start as it always did.
ALTER TABLE location_control ADD COLUMN upgrade_seconds INTEGER;
