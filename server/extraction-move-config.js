// Extraction move/equip: the ONE place for the capacity constants, the worn slot list and the server flag.
// Everything here is a DRAFT default awaiting the owner (see reports/extraction-a-move-equip-20261114/ASSUMPTIONS.md).
// The flag is OFF unless EXTRACTION_MOVE_ENABLED=true (and EXTRACTION_ENABLED=true): with it off no route, allowlist,
// table or column from this feature exists and today's behaviour is unchanged.

export const EXTRACTION_MOVE_ABI = 'move-ops-v1';

export const EXTRACTION_MOVE_CONFIG = Object.freeze({
  // Q-CAP default: backpack 12 equals today's EXTRACTION_DRAFT.backpack (extraction-config.js:17); pocket 1 equals the
  // hard-coded safeMax in run-service.mjs:14. The grid is a single row of cells 0..cap-1 (grid shape is part of Q-CAP).
  backpackCap: 12,
  pocketCap: 1,
  // One row per item today, so a slot holds one item. The G8 guard is written for a stack cap and is exact for any
  // value, but no merge/quantity column exists, so 1 is the only meaningful value until Q-STREAK is answered.
  stackCap: 1,
  // Worn slots are the gear kinds the server already rolls: GEAR in pt-extraction.js:53 -> item_key 'gear-<kind>-<rarity>'
  // (pt-extraction.js:76). A worn slot only takes gear of its own kind. ASSUMPTION: a gear kind is its own slot.
  wornSlots: Object.freeze(['tool', 'boots', 'charm', 'lantern'])
});

// zone (wire) -> extraction_boxes.state (storage). 'carried' and 'pocket' already exist (pt-extraction.js:291, :430).
export const ZONE_STATE = Object.freeze({ backpack: 'carried', pocket: 'pocket', worn: 'worn' });
export const STATE_ZONE = Object.freeze({ carried: 'backpack', pocket: 'pocket', worn: 'worn' });

export function extractionMoveEnabled(env = {}) {
  const v = env && env.EXTRACTION_MOVE_ENABLED;
  return typeof v === 'string' && v.trim().toLowerCase() === 'true' && env.EXTRACTION_ENABLED !== undefined
    && String(env.EXTRACTION_ENABLED).trim().toLowerCase() === 'true';
}

export function zoneCap(zone, cfg = EXTRACTION_MOVE_CONFIG) {
  return zone === 'backpack' ? cfg.backpackCap : zone === 'pocket' ? cfg.pocketCap : zone === 'worn' ? cfg.wornSlots.length : 0;
}

export function validSlot(zone, slot, cfg = EXTRACTION_MOVE_CONFIG) {
  if (typeof slot !== 'string') return false;
  if (zone === 'worn') return cfg.wornSlots.includes(slot);
  if (zone !== 'backpack' && zone !== 'pocket') return false;
  return /^\d{1,2}$/.test(slot) && Number(slot) < zoneCap(zone, cfg);
}

// Account delete (SPEC v3.1 s8): the ops table carries account_id. Kept apart from extractionDeleteStatements so a database
// without the (local-only, flag-gated) table cannot abort the existing delete batch; the caller wraps it in its own try/catch.
export function extractionMoveDeleteStatements(db, account) {
  return [db.prepare('DELETE FROM extraction_ops WHERE account_id = ?').bind(account)];
}

// Value basis for finish: with the flag ON a worn item still counts (G2 default until Q-EVAC-ITEMS); OFF is today's text.
export const finishStates = env => (extractionMoveEnabled(env) ? "state IN ('carried','worn')" : "state = 'carried'");
