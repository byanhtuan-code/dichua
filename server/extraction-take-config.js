// Extraction take (SPEC v3.3 section 3, owner DECISIONS.md:1756 item 1: a ground item goes to the backpack, or if there
// is no room it stays lying). OFF unless EXTRACTION_TAKE_ENABLED=true and EXTRACTION_ENABLED=true: with it off there is no
// route field, no handler answer and no pickup row (the table itself is part of CORE and stays empty).
// No number, price or payout lives here; the only constants are the id grammar and the per-run pickup count.

export const EXTRACTION_TAKE_ABI = 'take-op-v1';

// A pickup is created ONLY by the server inside the drop batch (pt-extraction.js handleExtractionDrop); a client never mints one.
export const PICKUP_CAP = 99;                   // pickups per run: ids g1..g99
export const PICKUP_ID = /^g([1-9]\d?)$/;       // g1..g99, no leading zero
// A taken item becomes an extraction_boxes row with the minted id b901..b999 (pickup n -> b(900+n)). Real box ids are
// b1..b37 (boxPlan, pt-extraction.js:99; extraction-config.js:16); tests pin that every plan id stays below b900 and the
// take statement refuses (id-collision) instead of aborting if a future plan ever reached a minted id.
export const TAKE_BOX_BASE = 900;
export const boxIdForPickup = pickupId => {
  const m = PICKUP_ID.exec(pickupId);
  return m ? 'b' + (TAKE_BOX_BASE + Number(m[1])) : '';
};

// Wire allowlist delta, merged by the route ONLY when the flag is on. The session comes from the sealed token, not from args.
export const TAKE_FIELDS = Object.freeze({ take: ['runId', 'pickupId', 'to', 'operationId'] });

export function extractionTakeEnabled(env = {}) {
  const v = env && env.EXTRACTION_TAKE_ENABLED;
  return typeof v === 'string' && v.trim().toLowerCase() === 'true' && env.EXTRACTION_ENABLED !== undefined
    && String(env.EXTRACTION_ENABLED).trim().toLowerCase() === 'true';
}
