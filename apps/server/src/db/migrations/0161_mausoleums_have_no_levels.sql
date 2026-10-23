-- Arca's Mausoleums stopped being ground anybody works up (maintainer, 2026-10-23).
--
-- A tomb is the city's trait and is worth how many you hold: thirty damage and thirty vitality on
-- every Death Cloak per tomb, and fifty more of them allowed. None of that ever read a level, and
-- the only thing the ladder paid was a small bed count that has been folded into the beds every
-- held block gives. So the ladder came off the eight of them entirely (`city/atlas.ts`), and
-- `isFixedGround` now holds the atlas to it at load.
--
-- Rows written before today may carry a level above one and may be mid-upgrade. `heldLevel` reads
-- a level on fixed ground as 1 whatever the row says, so nothing would break; the row is reset all
-- the same, because a save holding a number the game has stopped meaning is a trap for the next
-- person who queries it. Nothing is refunded: the maintainer's standing pre-launch rule is that
-- retired content is dropped outright (2026-09-29), and this is development, not a live game.
UPDATE location_control
SET level = 1,
    upgrading_until = NULL,
    upgrade_paid_json = NULL,
    upgrade_seconds = NULL
WHERE location_id IN (
  'candlemarket-tomb',
  'gravefields-mausoleums',
  'bellfounders-tomb',
  'printworks-tomb',
  'saints-rest-tomb',
  'bloodstone-tomb',
  'cloisters-tomb',
  'nave-tomb'
);
