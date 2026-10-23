-- The Annexe Uplink's special missions (2026-10-19), frozen on the run at launch.
--
-- A Miscellaneous job the Uplink found pays `special_percent` more resources (its XP is already in
-- `xp`) and draws a sure page on odds row `special_page_row` when it works. Both are frozen here so
-- losing the Uplink while the crew is out does not re-price the run. Null on every other row.
ALTER TABLE missions ADD COLUMN special_percent INTEGER;
ALTER TABLE missions ADD COLUMN special_page_row INTEGER;
