// Clan expansion economy (level A). Dust lives only in the serialized save (saves.save $.coins) and every
// dust movement is one D1 batch together with its escrow/capacity change. See docs/CLANS-EXPANSION-SPEC-DELTA-20261114.md.
// Price and step are DRAFT (null = undecided, never free). They can only be supplied by server code, never by the client or env.
import { json } from './pt-game.js';

// Requires Workers Paid / D1's 1,000-query invocation limit: 60 refunds use 243 batch statements plus reads.
export const EXPANSION_LIMITS = Object.freeze({ maxContributionsPerCampaign: 60, maxContributionsPerPayer: 3, receiptPage: 50 });
const KEY = /^[A-Za-z0-9_-]{16,128}$/;
const ASSERT = 'INSERT INTO clan_exp_assert(ok,tag) SELECT CASE WHEN ';
const err = (status, error, extra = {}) => json(status, { ok: false, error, ...extra });
const num = v => Number.isSafeInteger(v) ? v : null;
const cond = (db, sql, tag, ...args) => db.prepare(ASSERT + sql + ' THEN 1 ELSE 0 END,?').bind(...args, tag);
// Aborting assertion for callers that add a settlement to their own batch (security review 1.44 F4).
export const expansionAssert = cond;

// Valid only when step is a positive integer that reaches the maximum exactly and every step has a positive integer price.
// dustPrices[k] is the price of step k (0-based). A scalar dustPrice means the same price for every step (tests/legacy).
// poolOnlyFromStep: from this step index on no single payer may cover the whole price (omit for none).
export function expansionConfig(opts) {
  const c = opts && opts.expansion; if (!c) return null;
  const { initialCapacity: i, maxCapacity: m, capacityStep: s } = c;
  if (![i, m, s].every(v => Number.isSafeInteger(v) && v > 0) || m > 40 || i < 20 || m <= i || s > m - i || (m - i) % s) return null;
  const n = (m - i) / s;
  const prices = Array.isArray(c.dustPrices) ? [...c.dustPrices] : Array(n).fill(c.dustPrice);
  if (prices.length !== n || !prices.every(v => Number.isSafeInteger(v) && v > 0)) return null;
  const pf = Number.isSafeInteger(c.poolOnlyFromStep) && c.poolOnlyFromStep >= 0 ? c.poolOnlyFromStep : n;
  return { initialCapacity: i, maxCapacity: m, capacityStep: s, dustPrices: prices, poolOnlyFromStep: pf, version: Number.isSafeInteger(c.version) ? c.version : 1 };
}
const ledgerOf = save => {
  const l = save && save.clanLedger;
  return l && Number.isSafeInteger(l.seq) ? { seq: l.seq, debited: l.debited | 0, refunded: l.refunded | 0 } : { seq: 0, debited: 0, refunded: 0 };
};
async function readSave(db, account) {
  const row = await db.prepare('SELECT save,rev FROM saves WHERE account_id=?').bind(account).first();
  if (!row) return null;
  let save; try { save = JSON.parse(row.save); } catch { return null; }
  if (!save || typeof save !== 'object' || Array.isArray(save)) return null;
  return { rev: row.rev, save };
}
const receiptView = r => ({ id: r.id, campaignId: r.campaign_id, amount: r.amount, state: r.state, at: r.created_at });
const campaignView = (e, own) => e && ({ id: e.id, poolOnly: !!e.pool_only, state: e.state, fromCapacity: e.from_capacity, toCapacity: e.to_capacity, price: e.price, step: e.step,
  pooled: e.pooled, remaining: e.price - e.pooled, revision: e.revision, ...(own ? { mine: own } : {}) });

// ---- refund / settlement. Returns statements for ONE batch plus an assertion that every escrowed receipt was credited.
// authority {clanId, leader}: the campaign transition happens only while `leader` is still the clan's live leader at batch
// time (security review 1.44 F4: a cancel or archive that read leadership before a handover must not settle the successor's campaign).
export async function expansionRefundPlan(db, { campaignId, state, reason, now, expectedRevision = null, cancelKey = null, authority = null }) {
  const e = await db.prepare('SELECT * FROM clan_expansions WHERE id=?').bind(campaignId).first();
  if (!e || e.state !== 'open') return { statements: [], empty: true };
  const list = (await db.prepare("SELECT * FROM clan_expansion_contributions WHERE campaign_id=? AND state='escrowed' ORDER BY created_at,id").bind(campaignId).all()).results || [];
  const view = new Map(), st = [];
  // Without authority the transition is unchanged (the predicate is `? IS NULL`); with it, a lost leadership leaves the
  // campaign open and the 'settle-transition' assertion aborts the whole batch.
  const clanId = authority ? authority.clanId : null, leader = authority ? authority.leader : null;
  st.push(db.prepare(`UPDATE clan_expansions SET state=?,closed_at=?,reason=?,cancel_key=?,revision=revision+1 WHERE id=? AND state='open' AND (? IS NULL OR revision=?)
      AND (? IS NULL OR EXISTS(SELECT 1 FROM clans WHERE id=? AND leader_account=? AND archived_at IS NULL))`)
    .bind(state, now, reason, cancelKey, campaignId, expectedRevision, expectedRevision, clanId, clanId, leader));
  st.push(cond(db, "EXISTS(SELECT 1 FROM clan_expansions WHERE id=? AND state=? AND closed_at=?)", 'settle-transition', campaignId, state, now));
  for (const r of list) {
    let v = view.get(r.payer);
    if (!v) {
      const s = await readSave(db, r.payer);
      // Missing/corrupt/non-integer-dust save: fail closed, liability stays escrowed, nobody else is credited.
      if (!s || !Number.isSafeInteger(s.save.coins)) return { blocked: true, statements: [] };
      v = { rev: s.rev, coins: s.save.coins, ledger: ledgerOf(s.save) }; view.set(r.payer, v);
    }
    const before = v.rev, after = v.rev + 1, rid = crypto.randomUUID();
    const ledger = { seq: v.ledger.seq + 1, debited: v.ledger.debited, refunded: v.ledger.refunded + r.amount };
    st.push(db.prepare(`INSERT INTO clan_expansion_refunds(id,contribution_id,payer,amount,rev_before,rev_after,created_at)
      SELECT ?,c.id,c.payer,c.amount,?,?,? FROM clan_expansion_contributions c JOIN clan_expansions e ON e.id=c.campaign_id
      WHERE c.id=? AND c.state='escrowed' AND e.state=? AND e.closed_at=?`).bind(rid, before, after, now, r.id, state, now));
    st.push(db.prepare(`UPDATE saves SET save=json_set(save,'$.coins',CAST(? AS INTEGER),'$.clanLedger',json(?)),rev=rev+1
      WHERE account_id=? AND rev=? AND json_type(save,'$.coins')='integer' AND EXISTS(SELECT 1 FROM clan_expansion_refunds WHERE contribution_id=? AND rev_before=?)`)
      .bind(v.coins + r.amount, JSON.stringify(ledger), r.payer, before, r.id, before));
    st.push(cond(db, 'changes()=1 AND EXISTS(SELECT 1 FROM saves WHERE account_id=? AND rev>=?) AND EXISTS(SELECT 1 FROM clan_expansion_refunds WHERE contribution_id=?)', 'refund-credit', r.payer, after, r.id));
    st.push(db.prepare("UPDATE clan_expansion_contributions SET state='refunded',refund_id=(SELECT id FROM clan_expansion_refunds WHERE contribution_id=?) WHERE id=? AND state='escrowed'").bind(r.id, r.id));
    v.rev = after; v.coins += r.amount; v.ledger = ledger;
  }
  st.push(cond(db, "NOT EXISTS(SELECT 1 FROM clan_expansion_contributions WHERE campaign_id=? AND state='escrowed') AND (SELECT COUNT(*) FROM clan_expansion_refunds f JOIN clan_expansion_contributions c ON c.id=f.contribution_id WHERE c.campaign_id=?)=?",
    'settle-complete', campaignId, campaignId, list.length));
  return { statements: st, count: list.length };
}

// ---- route handlers. ctx: {db, account, own, route, method, request, body, now, config}
export async function handleExpansion(ctx) {
  const { db, account, own, route, method, now, config } = ctx;
  if (method === 'GET') return state(ctx);
  const b = ctx.body;
  if (route === 'expansion/contribute') return contribute(ctx, b);
  if (!own) return err(403, 'no-clan');
  if (own.leader_account !== own.account_id) return err(403, 'leader-only');
  if (route === 'expansion/open') return open(ctx, b);
  return cancel(ctx, b);
}

async function state({ db, account, own, config }) {
  if (!own) return err(403, 'no-clan');
  const clan = await db.prepare('SELECT capacity,capacity_revision FROM clans WHERE id=?').bind(own.clan_id).first();
  const e = await db.prepare("SELECT * FROM clan_expansions WHERE clan_id=? AND state='open'").bind(own.clan_id).first();
  const receipts = (await db.prepare('SELECT c.* FROM clan_expansion_contributions c JOIN clan_expansions e ON e.id=c.campaign_id WHERE c.payer=? AND e.clan_id=? ORDER BY c.created_at DESC,c.id LIMIT ?').bind(account, own.clan_id, EXPANSION_LIMITS.receiptPage).all()).results || [];
  const refunds = (await db.prepare('SELECT f.contribution_id,f.amount,f.created_at FROM clan_expansion_refunds f JOIN clan_expansion_contributions c ON c.id=f.contribution_id JOIN clan_expansions e ON e.id=c.campaign_id WHERE f.payer=? AND e.clan_id=? ORDER BY f.created_at DESC LIMIT ?').bind(account, own.clan_id, EXPANSION_LIMITS.receiptPage).all()).results || [];
  const stepIndex=(clan.capacity-config.initialCapacity)/config.capacityStep;
  return json(200, { ok: true, capacity: clan.capacity, capacityRevision: clan.capacity_revision, maxCapacity: config.maxCapacity,
    nextQuote: Number.isInteger(stepIndex) && stepIndex>=0 && clan.capacity < config.maxCapacity ? { fromCapacity:clan.capacity, toCapacity:clan.capacity+config.capacityStep, price:config.dustPrices[stepIndex], poolOnly:stepIndex>=config.poolOnlyFromStep, draft:true } : null,
    campaign: campaignView(e), receipts: receipts.map(receiptView), refunds: refunds.map(f => ({ id: f.contribution_id, amount: f.amount, at: f.created_at })),
    leader: own.leader_account === own.account_id });
}

async function open({ db, account, own, now, config }, b) {
  if (!b || !KEY.test(String(b.operationKey)) || !Number.isSafeInteger(b.expectedCapacityRevision)) return err(400, 'bad-body');
  const prior = await db.prepare('SELECT * FROM clan_expansions WHERE opener=? AND op_key=?').bind(account, b.operationKey).first();
  if (prior) return prior.clan_id === own.clan_id && prior.expected_capacity_revision === b.expectedCapacityRevision
    ? json(200, { ok: true, replay: true, campaign: campaignView(prior) }) : err(409, 'idempotency-conflict');
  const clan = await db.prepare('SELECT capacity,capacity_revision FROM clans WHERE id=?').bind(own.clan_id).first();
  if (clan.capacity_revision !== b.expectedCapacityRevision) return err(409, 'stale-campaign');
  if (clan.capacity + config.capacityStep > config.maxCapacity) return err(409, 'closed', { reason: 'max-capacity' });
  if ((clan.capacity - config.initialCapacity) % config.capacityStep) return err(409, 'closed', { reason: 'capacity-misaligned' });
  const stepIndex = (clan.capacity - config.initialCapacity) / config.capacityStep, price = config.dustPrices[stepIndex], poolOnly = stepIndex >= config.poolOnlyFromStep ? 1 : 0;
  const id = crypto.randomUUID();
  try {
    const r = await db.prepare(`INSERT INTO clan_expansions(id,clan_id,opener,op_key,from_capacity,to_capacity,expected_capacity_revision,price,step,config_version,created_at,state,pool_only)
      SELECT ?,c.id,?,?,c.capacity,c.capacity+?,c.capacity_revision,?,?,?,?,'open',? FROM clans c
      WHERE c.id=? AND c.leader_account=? AND c.archived_at IS NULL AND c.capacity_revision=? AND c.capacity+?<=?`)
      .bind(id, account, b.operationKey, config.capacityStep, price, config.capacityStep, config.version, now, poolOnly, own.clan_id, account, b.expectedCapacityRevision, config.capacityStep, config.maxCapacity).run();
    if (!(r.meta && r.meta.changes === 1)) return err(409, 'stale-campaign');
  } catch (e) {
    if (/UNIQUE constraint failed: clan_expansions\.clan_id/i.test(String(e && e.message)) || /clan_expansions_open/.test(String(e && e.message))) return err(409, 'closed', { reason: 'campaign-open' });
    throw e;
  }
  return json(200, { ok: true, campaign: campaignView(await db.prepare('SELECT * FROM clan_expansions WHERE id=?').bind(id).first()) });
}

async function cancel({ db, account, own, now }, b) {
  if (!b || typeof b.campaignId !== 'string' || b.campaignId.length > 64 || !KEY.test(String(b.operationKey)) || !Number.isSafeInteger(b.expectedRevision)) return err(400, 'bad-body');
  const e = await db.prepare('SELECT * FROM clan_expansions WHERE id=? AND clan_id=?').bind(b.campaignId, own.clan_id).first();
  if (!e) return err(404, 'not-found');
  if (e.state !== 'open') {
    if (e.state === 'cancelled' && e.cancel_key === b.operationKey) return json(200, { ok: true, replay: true, campaign: campaignView(e) });
    return err(409, 'closed');
  }
  if (e.revision !== b.expectedRevision) return err(409, 'stale-campaign');
  const plan = await expansionRefundPlan(db, { campaignId: e.id, state: 'cancelled', reason: 'leader-cancel', now, expectedRevision: b.expectedRevision, cancelKey: b.operationKey,
    authority: { clanId: own.clan_id, leader: own.account_id } });
  if (plan.blocked) return err(503, 'refund-blocked');
  try { await db.batch(plan.statements); }
  catch (x) {
    if (!/clanexp:assert/.test(String(x && x.message))) throw x;
    // An identical racing cancel may already have settled it: report that one outcome, never a second refund.
    const cur = await db.prepare('SELECT * FROM clan_expansions WHERE id=?').bind(e.id).first();
    if (cur && cur.state === 'open' && !await db.prepare('SELECT 1 FROM clans WHERE id=? AND leader_account=? AND archived_at IS NULL').bind(own.clan_id, own.account_id).first()) return err(403, 'leader-only');
    return cur && cur.state === 'cancelled' && cur.cancel_key === b.operationKey ? json(200, { ok: true, replay: true, campaign: campaignView(cur) }) : err(409, cur && cur.state !== 'open' ? 'closed' : 'stale-campaign');
  }
  return json(200, { ok: true, campaign: campaignView(await db.prepare('SELECT * FROM clan_expansions WHERE id=?').bind(e.id).first()) });
}

async function contribute({ db, account, own, now }, b) {
  if (!b || typeof b.campaignId !== 'string' || b.campaignId.length > 64 || !KEY.test(String(b.idempotencyKey)) ||
      !Number.isSafeInteger(b.amount) || b.amount <= 0 || !Number.isSafeInteger(b.expectedSaveRevision) || b.expectedSaveRevision < 0) return err(400, 'bad-body');
  const fingerprint = b.campaignId + ':' + b.amount;
  const replay = async () => {
    const r = await db.prepare('SELECT * FROM clan_expansion_contributions WHERE payer=? AND idem_key=?').bind(account, b.idempotencyKey).first();
    if (!r) return null;
    if (r.fingerprint !== fingerprint) return err(409, 'idempotency-conflict');
    const e = await db.prepare('SELECT * FROM clan_expansions WHERE id=?').bind(r.campaign_id).first();
    return json(200, { ok: true, replay: true, receipt: receiptView(r), campaign: campaignView(e), saveRevision: r.rev_after });
  };
  const old = await replay(); if (old) return old;
  if (!own) return err(403, 'no-clan');
  const e = await db.prepare('SELECT * FROM clan_expansions WHERE id=? AND clan_id=?').bind(b.campaignId, own.clan_id).first();
  if (!e) return err(404, 'not-found');
  if (e.state !== 'open') return err(409, 'closed');
  if (b.amount > e.price - e.pooled) return err(409, 'overfund', { remaining: e.price - e.pooled });
  if (e.pool_only) {
    const mine = (await db.prepare('SELECT COALESCE(SUM(amount),0) AS n FROM clan_expansion_contributions WHERE campaign_id=? AND payer=?').bind(e.id, account).first()).n;
    if (mine + b.amount >= e.price) return err(409, 'pool-only', { remaining: e.price - e.pooled });
  }
  const counts = await db.prepare('SELECT COUNT(*) AS n,SUM(payer=?) AS mine FROM clan_expansion_contributions WHERE campaign_id=?').bind(account, e.id).first();
  if (counts.n >= EXPANSION_LIMITS.maxContributionsPerCampaign || (counts.mine || 0) >= EXPANSION_LIMITS.maxContributionsPerPayer) return err(409, 'closed', { reason: 'contribution-limit' });
  const s = await readSave(db, account);
  if (!s || !Number.isSafeInteger(s.save.coins)) return err(409, 'insufficient-dust');
  if (s.rev !== b.expectedSaveRevision) return err(409, 'stale-save', { saveRevision: s.rev });
  if (s.save.coins < b.amount) return err(409, 'insufficient-dust');
  const rid = crypto.randomUUID(), nonce = crypto.randomUUID(), before = s.rev, after = s.rev + 1;
  const l = ledgerOf(s.save), ledger = { seq: l.seq + 1, debited: l.debited + b.amount, refunded: l.refunded };
  const full = b.amount === e.price - e.pooled;
  const st = [
    // Receipt: every later statement is gated by this fresh nonce, not by "a receipt exists".
    db.prepare(`INSERT INTO clan_expansion_contributions(id,campaign_id,payer,idem_key,amount,fingerprint,nonce,rev_before,rev_after,created_at,state)
      SELECT ?,e.id,?,?,?,?,?,?,?,?,'escrowed' FROM clan_expansions e JOIN clans c ON c.id=e.clan_id
      WHERE e.id=? AND e.state='open' AND e.revision=? AND c.archived_at IS NULL AND c.capacity=e.from_capacity AND c.capacity_revision=e.expected_capacity_revision
        AND e.pooled+?<=e.price AND EXISTS(SELECT 1 FROM clan_members m WHERE m.clan_id=c.id AND m.account_id=?)
        AND (SELECT COUNT(*) FROM clan_expansion_contributions x WHERE x.campaign_id=e.id)<${EXPANSION_LIMITS.maxContributionsPerCampaign}
        AND (e.pool_only=0 OR (SELECT COALESCE(SUM(x.amount),0) FROM clan_expansion_contributions x WHERE x.campaign_id=e.id AND x.payer=?)+?<e.price)`)
      .bind(rid, account, b.idempotencyKey, b.amount, fingerprint, nonce, before, after, now, e.id, e.revision, b.amount, own.account_id, account, b.amount),
    db.prepare(`UPDATE saves SET save=json_set(save,'$.coins',CAST(? AS INTEGER),'$.clanLedger',json(?)),rev=rev+1
      WHERE account_id=? AND rev=? AND json_type(save,'$.coins')='integer' AND json_extract(save,'$.coins')>=?
        AND EXISTS(SELECT 1 FROM clan_expansion_contributions WHERE id=? AND nonce=? AND state='escrowed')`)
      .bind(s.save.coins - b.amount, JSON.stringify(ledger), account, before, b.amount, rid, nonce),
    // changes()=1: THIS debit UPDATE must have matched. A competing ordinary save that moved rev past `before` would
    // otherwise leave rev=after true while nothing was debited (security review 1.44 F3); the abort rolls back the
    // receipt, the pool and any capacity change with it. Same pattern as the refund credit above.
    cond(db, 'changes()=1 AND EXISTS(SELECT 1 FROM saves WHERE account_id=? AND rev=?) AND EXISTS(SELECT 1 FROM clan_expansion_contributions WHERE id=? AND nonce=?)', 'debit', account, after, rid, nonce),
    db.prepare("UPDATE clan_expansions SET pooled=pooled+?,revision=revision+1 WHERE id=? AND state='open' AND pooled+?<=price AND EXISTS(SELECT 1 FROM clan_expansion_contributions WHERE id=? AND nonce=?)")
      .bind(b.amount, e.id, b.amount, rid, nonce),
    cond(db, "(SELECT COALESCE(SUM(amount),0) FROM clan_expansion_contributions WHERE campaign_id=? AND state='escrowed')=(SELECT pooled FROM clan_expansions WHERE id=?)", 'escrow', e.id, e.id),
    // Final funding: capacity CAS + terminal state + consumption in the same batch. Zero rows is fine only while not fully funded.
    db.prepare(`UPDATE clans SET capacity=(SELECT to_capacity FROM clan_expansions WHERE id=?),capacity_revision=capacity_revision+1
      WHERE id=? AND capacity=(SELECT from_capacity FROM clan_expansions WHERE id=?) AND capacity_revision=(SELECT expected_capacity_revision FROM clan_expansions WHERE id=?)
        AND EXISTS(SELECT 1 FROM clan_expansions WHERE id=? AND state='open' AND pooled=price)`).bind(e.id, e.clan_id, e.id, e.id, e.id),
    db.prepare("UPDATE clan_expansions SET state='completed',closed_at=?,revision=revision+1 WHERE id=? AND state='open' AND pooled=price").bind(now, e.id),
    db.prepare("UPDATE clan_expansion_contributions SET state='consumed' WHERE campaign_id=? AND state='escrowed' AND EXISTS(SELECT 1 FROM clan_expansions WHERE id=? AND state='completed')").bind(e.id, e.id),
    cond(db, `(SELECT state FROM clan_expansions WHERE id=?)='completed' AND (SELECT capacity FROM clans WHERE id=?)=(SELECT to_capacity FROM clan_expansions WHERE id=?)
      OR (SELECT state FROM clan_expansions WHERE id=?)='open' AND (SELECT pooled FROM clan_expansions WHERE id=?)<(SELECT price FROM clan_expansions WHERE id=?)`, 'completion', e.id, e.clan_id, e.id, e.id, e.id, e.id)
  ];
  try { await db.batch(st); }
  catch (x) {
    if (!/clanexp:assert/.test(String(x && x.message))) throw x;
    // A racing identical request may have won; otherwise report why this one lost. Nothing was written.
    const won = await replay(); if (won) return won;
    const cur = await db.prepare('SELECT state FROM clan_expansions WHERE id=?').bind(e.id).first();
    return err(409, cur && cur.state !== 'open' ? 'closed' : 'stale-campaign');
  }
  const cur = await db.prepare('SELECT * FROM clan_expansions WHERE id=?').bind(e.id).first();
  const r = await db.prepare('SELECT * FROM clan_expansion_contributions WHERE id=?').bind(rid).first();
  return json(200, { ok: true, receipt: receiptView(r), campaign: campaignView(cur), saveRevision: after, completed: cur.state === 'completed' });
}
