// A2 server wallet (spec gdd/SPEC-A2-MEGA-ACQUISITION-146-20261119.md "Wallet seed", Review A F3/F4/F5 correction).
// One row per migrated account: the migration receipt (seed), the economy epoch and revision, and the state the wallet
// last wrote. The account's stored save stays the one copy every writer reads and writes under its revision CAS:
//   - the seed is lazy and once per account, from the server's last accepted save row, at the first A2 request;
//   - draws and stone spends (server/mega-region-paid.js, server/mega-region-spend.js) commit save + wallet together;
//   - any balance change another server writer committed since the wallet's last transaction (calendar, follow reward,
//     trade, ...) or an updated client uploaded is reconciled into the wallet's journal at the next wallet transaction
//     ('sync:<save rev>' entries), so no wallet write ever overwrites a newer save or a committed spend;
//   - an old cached client (no `a2: 2` upload marker) cannot change the protected economy fields, and no upload can
//     change the A2 fields (stones, levels, pity, economy marker); unrelated progress is kept.
// Optional operator pins (env A2_WALLET_SNAPSHOTS[account]) keep the earlier frozen-manifest rule for that account.
import { projectA2Save } from './mega-region-server.js';
export const walletEnabled = env => env?.A2_SERVER_WALLET === true || env?.A2_SERVER_WALLET === 'true';
export const WALLET_PROTOCOL = 2;
// Fields an old cached client may not change on a migrated account.
export const PROTECTED = Object.freeze(['tickets','coins','owned','shiny','pity','fresh','target','megaRegion','megaLevel','limitedMega','regions']);
// Fields only the wallet/spend transactions write: an upload always keeps the stored copy.
export const SERVER_ONLY = Object.freeze(['megaRegion','megaLevel','a2Economy']);
export const WALLET_SCHEMA = Object.freeze([
  'CREATE TABLE IF NOT EXISTS a2_wallet(account_id TEXT PRIMARY KEY, epoch TEXT NOT NULL, revision INTEGER NOT NULL, created INTEGER NOT NULL, source_id TEXT NOT NULL UNIQUE, source_hash TEXT NOT NULL, state TEXT NOT NULL, token TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS a2_wallet_seed(account_id TEXT PRIMARY KEY, epoch TEXT NOT NULL, source_id TEXT NOT NULL UNIQUE, source_hash TEXT NOT NULL, source_rev INTEGER NOT NULL, cutoff INTEGER NOT NULL, imported TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS a2_wallet_entry(account_id TEXT NOT NULL, epoch TEXT NOT NULL, id TEXT NOT NULL, instrument TEXT NOT NULL, delta INTEGER NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(account_id,epoch,id,instrument))',
  'CREATE TABLE IF NOT EXISTS a2_draw_op(account_id TEXT NOT NULL, epoch TEXT NOT NULL, id TEXT NOT NULL, intent TEXT NOT NULL, receipt TEXT NOT NULL, token TEXT NOT NULL UNIQUE, PRIMARY KEY(account_id,epoch,id))'
]);
export const stable = value => JSON.stringify(value, function (_key, v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) return Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]]));
  return v;
});
export async function walletExists(db) {
  return !!(await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='a2_wallet'").first());
}
export async function walletRow(db, account) {
  if (!db || !await walletExists(db)) return null;
  return db.prepare('SELECT * FROM a2_wallet WHERE account_id=?').bind(account).first();
}
export async function ensureWalletSchema(db) {
  if (!await walletExists(db)) await db.batch(WALLET_SCHEMA.map(sql => db.prepare(sql)));
}
// Identity changes and migration serialize through transaction-time predicates in both directions.
export function walletLinkGuard(db,accounts,hasWallet) {
  const sql=hasWallet?`NOT EXISTS(SELECT 1 FROM a2_wallet WHERE account_id IN (${accounts.map(()=>'?').join(',')}))`:
    "NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='a2_wallet')";
  return db.prepare(`SELECT json(CASE WHEN ${sql} THEN '{}' ELSE 'a2-wallet-link-conflict' END)`).bind(...(hasWallet?accounts:[]));
}
async function canonicalFence(db,account) {
  const parts=[],args=[];
  for (const [table,source,target] of [['account_links','google_id','tg_id'],['password_aliases','source','target']]) {
    const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").bind(table).first();
    if (exists) {parts.push(`NOT EXISTS(SELECT 1 FROM ${table} WHERE ${source}=? AND ${target}<>?)`);args.push(account,account);}
    else parts.push(`NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='${table}')`);
  }
  return {sql:parts.join(' AND '),args};
}
const balance = n => Number.isSafeInteger(n) && n >= 0;
const EPOCH = /^[A-Za-z0-9_-]{1,80}$/;
export const DEFAULT_EPOCH = 'a2-146';
const sha256 = async text => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2,'0')).join('');
function pinOf(env, account) {
  let manifest = env?.A2_WALLET_SNAPSHOTS;
  if (typeof manifest === 'string') { try { manifest=JSON.parse(manifest); } catch { return {invalid:true}; } }
  return manifest && Object.hasOwn(manifest, account) ? manifest[account] : null;
}
/* Lazy seed (Review A F5): once per account, from the server's last accepted save row, inside one D1 batch that only
 * lands while that exact row is still current and the account is canonical. A save that changes in between makes the
 * batch insert nothing; the seed then re-reads the newer accepted row (a pinned account answers snapshot-conflict). */
export async function seedWallet(db, account, env, now = Date.now()) {
  await ensureWalletSchema(db);
  const pin = pinOf(env, account);
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await walletRow(db, account);
    if (existing) return { row:existing };
    const current = await db.prepare('SELECT save,rev,updated_at FROM saves WHERE account_id=?').bind(account).first();
    if (!current) return {error:'snapshot-unavailable'};
    let state; try { state=JSON.parse(current.save); } catch { return {error:'snapshot-unavailable'}; }
    if (!balance(state.coins) || !balance(state.tickets?.t1) || !balance(state.tickets?.t10) || !balance(state.created)) return {error:'snapshot-unavailable'};
    const hash = await sha256(current.save);
    let source;
    if (pin) {
      if (pin.invalid || pin.account !== account || typeof pin.sourceId !== 'string' || !pin.sourceId || typeof pin.epoch !== 'string' ||
          !EPOCH.test(pin.epoch) || !Number.isSafeInteger(pin.sourceRev) || pin.sourceRev < 1 || !balance(pin.cutoff) ||
          typeof pin.save !== 'string' || pin.sha256 !== await sha256(pin.save)) return {error:'snapshot-unavailable'};
      if (current.rev !== pin.sourceRev || current.save !== pin.save) return {error:'snapshot-conflict'};
      source = { sourceId:pin.sourceId, epoch:pin.epoch, cutoff:pin.cutoff };
    } else {
      // The same accepted bytes can seed one wallet only (source_id is UNIQUE), so a copied save cannot import twice.
      source = { sourceId:'save-'+hash, epoch:EPOCH.test(env?.A2_WALLET_EPOCH||'') ? env.A2_WALLET_EPOCH : DEFAULT_EPOCH,
        cutoff:balance(current.updated_at) ? current.updated_at : now };
    }
    const token=crypto.randomUUID();
    const identity=await canonicalFence(db,account);
    try {
      await db.batch([
        db.prepare(`INSERT INTO a2_wallet(account_id,epoch,revision,created,source_id,source_hash,state,token) SELECT ?,?,0,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM saves WHERE account_id=? AND rev=? AND save=?) AND ${identity.sql}`)
          .bind(account,source.epoch,state.created,source.sourceId,hash,current.save,token,account,current.rev,current.save,...identity.args),
        db.prepare("INSERT INTO a2_wallet_seed(account_id,epoch,source_id,source_hash,source_rev,cutoff,imported) VALUES(?,?,?,?,?,?,CASE WHEN changes()=1 THEN ? ELSE json('a2-seed-conflict') END)")
          .bind(account,source.epoch,source.sourceId,hash,current.rev,source.cutoff,current.save),
        ...['t1','t10','coins'].map(instrument => db.prepare('INSERT INTO a2_wallet_entry(account_id,epoch,id,instrument,delta,revision) VALUES(?,?,?,?,?,0)')
          .bind(account,source.epoch,'seed:'+source.sourceId,instrument,instrument==='coins'?state.coins:state.tickets[instrument]))
      ]);
      return {row:await walletRow(db,account)};
    } catch (error) {
      const winner=await walletRow(db,account);
      if (winner) return {row:winner};
      if (!/UNIQUE|constraint|malformed JSON/i.test(String(error))) throw error;
      const moved = await db.prepare('SELECT rev,save FROM saves WHERE account_id=?').bind(account).first();
      // Pinned, or the same bytes already seeded another account, or not canonical: refuse without a partial wallet.
      if (pin || !moved || (moved.rev === current.rev && moved.save === current.save)) return {error:'snapshot-conflict'};
    }
  }
  return {error:'snapshot-conflict'};
}
/* The save a wallet transaction starts from: the current accepted save (every writer's progress, committed spends
 * included), with the wallet-owned economy marker. Nothing from `state` overwrites the save (Review A F3/F4). */
export function projection(current, state, row, revision = row.revision) {
  const save=structuredClone(current);
  save.created=row.created;
  if (revision>0) save.a2Economy={protocol:WALLET_PROTOCOL,epoch:row.epoch,revision,paidPulls:state.a2Economy?.paidPulls||0,targetRevision:state.a2Economy?.targetRevision||0};
  else delete save.a2Economy;
  return save;
}
/* Journal of balance changes the wallet did not make itself since its last transaction (another server writer or an
 * updated client): one entry per instrument, keyed by the save revision they were committed at. */
export function syncStatements(db, account, row, state, save, rev) {
  const deltas={t1:(save.tickets?.t1??0)-(state.tickets?.t1??0),t10:(save.tickets?.t10??0)-(state.tickets?.t10??0),coins:(save.coins??0)-(state.coins??0)};
  if (!Object.values(deltas).every(Number.isSafeInteger)) return null;
  return Object.entries(deltas).filter(([,d])=>d!==0).map(([instrument,delta])=>db.prepare('INSERT INTO a2_wallet_entry(account_id,epoch,id,instrument,delta,revision) VALUES(?,?,?,?,?,?)')
    .bind(account,row.epoch,'sync:'+rev,instrument,delta,row.revision));
}
/* Save route, after the A2 projection (server/pt-cloud.js): a migrated account keeps the stored copy of the server-only
 * fields, and an old cached client (no `a2: 2` marker) may not change a protected economy field. Returns the refusal,
 * or null after fixing the server-only fields in place. The stored copy is itself projected from the server rows first
 * (Review A recheck P1): a stone or level proof accepted before the row projection existed is never restored. */
export async function walletSaveFence(db,account,save,previous,{updated=false}={}) {
  const row=await walletRow(db,account);
  if (!row) return null;
  const refuse={error:'conflict',reason:'pc-update',updateRequired:true,messageKey:'megaRegion.updateRequired',message:'Update the game to use region banners. Your progress is kept.'};
  if (!previous || save.created!==row.created || previous.created!==row.created) return refuse;
  const stored=structuredClone(previous);
  await projectA2Save(db,account,stored);
  for (const key of SERVER_ONLY) { if (Object.hasOwn(stored,key)) save[key]=structuredClone(stored[key]); else delete save[key]; }
  if (!updated && (PROTECTED.some(key=>stable(save[key])!==stable(stored[key])) || (save.stats?.pulls||0)!==(stored.stats?.pulls||0))) return refuse;
  return null;
}
