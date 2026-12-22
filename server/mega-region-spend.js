// Mega access A2, 1.46: the server spends a stored region Mega stone (spec
// SPEC-A2-MEGA-ACQUISITION-146-20261119.md, the owner «11. Да» 19.11.2026). The page sends the stone and the use it previewed;
// the server checks that use with the shared model (js/systems/mega-region.js applyStone) on the stored save and writes
// the save, the operation and the spend row in ONE db.batch:
//   - the save CAS (account, rev, exact stored text) carries the stone flip, its use receipt, the level id or the dust;
//   - mega_region_spend has the stone as its key, so a stone is consumed once whatever the operation id;
//   - mega_region_op keeps the operation id, so a replay returns the first answer and a changed body is refused.
// A refusal writes nothing (no operation row): the page may retry the same id after it adopts the newer save.
// A save upload can never spend a server-issued stone (server/pt-cloud.js refuses an unproven spend while a flag is on,
// server/mega-region-server.js unprovenStoneSpend; it lives there so server/pt-cloud.js never imports this route).
// Flags off: no new spend; a committed spend is still returned for its own operation id (recovery after rollback).
// Review A correction: ownership and levels come from the server rows only (F2); a migrated account spends inside the
// wallet transaction, which advances the economy revision and journals the dust (F4); the Limited shiny receipt id is
// numeric (F6).
import { json, body, gameContext, playerRow, dbError } from './pt-game.js';
import { archivedLine, archivedReply, MAX_SAVE_BYTES } from './pt-cloud.js';
import { megaRegionPoolsEnabled, megaLevelsEnabled } from './mega-region-flags.js';
import { ensureSpendSchema, MEGA_REGION_SPEND_SCHEMA, a2Rows, rowOwnership } from './mega-region-server.js';
import { megaState } from './c8-mega-ledger.js';
import { walletRow, projection, syncStatements, WALLET_PROTOCOL } from './mega-region-wallet.js';

export { ensureSpendSchema, MEGA_REGION_SPEND_SCHEMA };

const USES = ['unlock', 'shiny', 'level', 'dust'];
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(id);
const intentOf = b => ({ kind: 'spend', id: b.id, created: b.created, stone: b.stone, use: b.use, confirm: b.confirm === true });
function valid(b) {
  return validId(b.id) && Number.isSafeInteger(b.created) && Number.isSafeInteger(b.rev) && b.rev >= 1 &&
    typeof b.stone === 'string' && b.stone.startsWith('mr:') && b.stone.length <= 200 && USES.includes(b.use) &&
    (b.confirm === undefined || typeof b.confirm === 'boolean') && (b.use !== 'dust' || b.confirm === true);
}
async function outcome(db, account, b) {
  const row = await db.prepare('SELECT state, intent, receipt, error FROM mega_region_op WHERE account_id = ? AND id = ?').bind(account, b.id).first();
  if (!row) return null;
  if (row.intent !== JSON.stringify(intentOf(b))) return { status: 409, error: 'intent-mismatch', terminal: true, committed: false };
  if (row.state !== 'committed') return { status: 409, error: row.error || 'rejected', terminal: true, committed: false };
  const current = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
  return { status: 200, ok: true, repeat: true, terminal: true, committed: true, receipt: JSON.parse(row.receipt),
    operation: { state: 'committed', intent: intentOf(b) }, ...(current ? { save: JSON.parse(current.save), rev: current.rev } : {}) };
}
/* A refusal changes nothing. `retry`: the page may send the same operation again after adopting the newer save. */
const reject = (error, retry = false) => ({ status: 409, error, terminal: !retry, committed: false });

/* Ownership from every server source, never from the request or an accepted upload: region stones spent by this route
 * (mega_region_spend joined with mega_region_receipt, server/mega-region-server.js a2Rows), the C8 ledger (event_claims,
 * server/c8-mega-ledger.js megaState: Mega unlocks and receipted Limited grants) and the stored Limited ledger's
 * receipted shiny form (existing Limited semantics). Levels are the level spend rows of the form. Returns null when the
 * ledger cannot answer, so nothing is spent on a guess. */
export async function ownership(db, account, save, env, MR) {
  let forms;
  // No event_claims table: the C8 ledger has never granted anything here, so it owns nothing (not a guess). A ledger
  // that exists but cannot answer still returns null.
  const ledger = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='event_claims'").first();
  try { forms = ledger ? (await megaState(db, account, env)).forms : []; } catch { return null; }
  if (!Array.isArray(forms)) return null;
  const rows = rowOwnership(await a2Rows(db, account, save?.created)), region = rows.owned;
  const lm = isMap(save?.limitedMega) ? save.limitedMega : {};
  const limitedShiny = form => isMap(lm.shiny) && lm.shiny[form] === true && isMap(lm.owned) && lm.owned[form] === true &&
    isMap(lm.receipts) && Object.entries(lm.receipts).some(([id, r]) => /^limited:\d+:shiny:\d+$/.test(id) && isMap(r) && r.id === id && r.kind === 'shiny' && r.form === form);
  const levelMax = globalThis.MEGA_REGION_POOLS?.levelMax ?? 0;
  return {
    species: form => isMap(save?.owned) && !!save.owned[parseInt(form, 10)],
    owns: form => region.has(form) || forms.some(f => f.formKey === form && f.owned === true),
    shinyOwns: form => region.get(form)?.shiny === true || limitedShiny(form),
    levelOf: form => Math.min(levelMax, (rows.levels.get(form) || []).length)
  };
}

/* The one use the shared model (js/systems/mega-region.js applyStone) makes of this stone with the server's ownership:
 * missing form -> unlock (only for a species the player owns, never a new Pokemon); shiny stone of a form whose shiny is
 * missing -> shiny first; owned -> +1 level (MEGA_LEVELS on) up to the cap, then the overflow dust. The page must have
 * previewed exactly that use; anything else is refused. Returns the use, or null. */
export function decide(MR, save, stone, use, levelsOn, own) {
  const owned = own.owns(stone.form), shinyOwned = own.shinyOwns(stone.form);
  if (!owned && !own.species(stone.form)) return null;
  const ctx = { owns: () => owned, shinyOwns: () => shinyOwned, levels: levelsOn === true, withOld: false, levelOf: own.levelOf };
  return MR.applyStone(save, stone, ctx) === use ? use : null;
}

export async function spendRegionStone(db, account, b, env, now) {
  if (!valid(b)) return { status: 400, error: 'bad-spend' };
  // Rollback: with both flags off nothing is created or written; a committed spend is still returned for its own id.
  if (!megaRegionPoolsEnabled(env) && !megaLevelsEnabled(env)) {
    const known = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mega_region_op'").first();
    const committed = known ? await outcome(db, account, b) : null;
    return committed?.committed === true ? committed : { status: 404, error: 'not-found' };
  }
  await ensureSpendSchema(db);
  const replay = await outcome(db, account, b);
  if (replay) return replay;
  const current = await db.prepare('SELECT save, rev FROM saves WHERE account_id = ?').bind(account).first();
  if (!current || current.rev !== b.rev) return reject('conflict', true);
  // A migrated account spends inside its wallet transaction (Review A F4): the save it starts from is the accepted save
  // (projection never overwrites it), and the wallet row is compared-and-advanced in the same batch.
  const wallet = await walletRow(db, account), walletState = wallet ? JSON.parse(wallet.state) : null;
  const save = wallet ? projection(JSON.parse(current.save), walletState, wallet) : JSON.parse(current.save);
  const opening = wallet ? structuredClone(save) : null;
  if (save.created !== b.created) return reject('save-line');
  const grant = await db.prepare('SELECT id, region, form, shiny, seq FROM mega_region_receipt WHERE account_id = ? AND id = ?').bind(account, b.stone).first();
  const stone = save.megaRegion?.stones?.[b.stone];
  if (!grant || !isMap(stone) || stone.id !== grant.id || stone.region !== grant.region || stone.form !== grant.form ||
      (stone.shiny === true) !== !!grant.shiny || stone.at !== grant.seq) return reject('unknown-stone');
  if (stone.used === true || await db.prepare('SELECT 1 AS x FROM mega_region_spend WHERE account_id = ? AND stone_id = ?').bind(account, b.stone).first())
    return reject('spent');
  const MR = globalThis.MegaRegion;
  const coinsBefore = save.coins;
  if (b.use === 'dust' && !(Number.isSafeInteger(coinsBefore) && coinsBefore >= 0)) return reject('invalid-economy');
  const own = await ownership(db, account, save, env, MR);
  if (!own) return { status: 503, error: 'unavailable', terminal: false, committed: false };
  const use = decide(MR, save, stone, b.use, megaLevelsEnabled(env), own);
  if (!use) {
    // Ownership rows are read after the save: if another spend landed in between, the refusal may rest on a newer
    // state than the save; answer the retryable conflict so the page adopts the newer save first.
    const now2 = await db.prepare('SELECT rev FROM saves WHERE account_id = ?').bind(account).first();
    return now2?.rev !== b.rev ? reject('conflict', true) : reject('not-allowed');
  }
  const dust = use === 'dust' ? save.coins - coinsBefore : 0;
  const revision = wallet ? wallet.revision + 1 : 0;
  if (wallet) save.a2Economy = { protocol: WALLET_PROTOCOL, epoch: wallet.epoch, revision,
    paidPulls: walletState.a2Economy?.paidPulls || 0, targetRevision: walletState.a2Economy?.targetRevision || 0 };
  const sync = wallet ? syncStatements(db, account, wallet, walletState, opening, current.rev) : [];
  if (!sync) return reject('invalid-economy');
  save.updated = now;
  const encoded = JSON.stringify(save);
  if (new TextEncoder().encode(encoded).length > MAX_SAVE_BYTES) return reject('too-large');
  const receipt = { ...intentOf(b), form: stone.form, shiny: stone.shiny === true, region: stone.region, ...(dust ? { dust } : {}),
    level: use === 'level' ? own.levelOf(stone.form) + 1 : use === 'dust' ? own.levelOf(stone.form) : null,
    ...(wallet ? { economyRevision: revision } : {}) };
  const statements = [
    db.prepare('UPDATE saves SET save = ?, rev = rev + 1, updated_at = ? WHERE account_id = ? AND rev = ? AND save = ?').bind(encoded, now, account, b.rev, current.save),
    // A lost CAS makes json() fail right here and the whole batch rolls back (as in server/mega-region-pull.js).
    db.prepare("INSERT INTO mega_region_op(account_id, id, state, intent, receipt, error, at) VALUES(?, ?, 'committed', ?, json(CASE WHEN changes() = 1 THEN ? ELSE 'mega-region-cas-conflict' END), NULL, ?)")
      .bind(account, b.id, JSON.stringify(intentOf(b)), JSON.stringify(receipt), now),
    // Plain INSERT: a second spend of the same stone (any operation id) aborts the batch.
    db.prepare('INSERT INTO mega_region_spend(account_id, stone_id, op, use, form, dust, at) VALUES(?, ?, ?, ?, ?, ?, ?)')
      .bind(account, b.stone, b.id, use, stone.form, dust, now),
    ...(wallet ? [
      // Wallet compare-and-advance: any other wallet transaction since the read aborts this whole batch.
      db.prepare('UPDATE a2_wallet SET state = ?, revision = revision + 1, token = ? WHERE account_id = ? AND epoch = ? AND revision = ? AND state = ?')
        .bind(encoded, crypto.randomUUID(), account, wallet.epoch, wallet.revision, wallet.state),
      db.prepare("SELECT json(CASE WHEN changes() = 1 THEN '{}' ELSE 'a2-wallet-cas-conflict' END)"),
      ...sync,
      ...(dust ? [db.prepare('INSERT INTO a2_wallet_entry(account_id, epoch, id, instrument, delta, revision) VALUES(?, ?, ?, ?, ?, ?)')
        .bind(account, wallet.epoch, 'spend:' + b.id, 'coins', dust, revision)] : [])
    ] : [])
  ];
  try { await db.batch(statements); }
  catch (e) {
    if (/malformed JSON|UNIQUE constraint|PRIMARY KEY/i.test(String(e?.message))) return (await outcome(db, account, b)) || reject('conflict', true);
    throw e;
  }
  return { status: 200, ok: true, terminal: true, committed: true, receipt, operation: { state: 'committed', intent: intentOf(b) }, save, rev: b.rev + 1 };
}

export async function handleMegaRegionSpend(request, env, { now = Date.now(), cfg = null } = {}) {
  try {
    if (request.method !== 'POST') return megaRegionPoolsEnabled(env) || megaLevelsEnabled(env) ? json(405, { error: 'method' }) : json(404, { error: 'not-found' });
    const c = await gameContext(request, env, now, cfg);
    if (c.error) return c.error;
    if (!c.account) return json(401, { error: 'signed-out' });
    if ((await playerRow(c.db, c.account))?.banned) return json(403, { error: 'locked' });
    const b = await body(request);
    if (!b) return json(400, { error: 'bad-body' });
    const archived = await archivedLine(c.db, c.account, b.created);
    if (archived) return json(409, archivedReply(archived));
    const result = await spendRegionStone(c.db, c.account, b, env, now);
    return json(result.status, result, { 'Cache-Control': 'no-store' });
  } catch (e) { return dbError(e); }
}
