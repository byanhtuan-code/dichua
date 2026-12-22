/* D1 persistence for chat v1 (migration 0018_chat.sql). D1 is the source of truth for history; the Durable Object keeps
   a cache of the same window so ordinary reads cost no D1 row.
   - chat_messages: one row per message, id = "<channel>:<seq>", seq monotonic per channel. account_id is internal and
     is never returned to a browser: the public shape carries the nick only.
   - chat_moments: one row per server event already published, the dedupe lock for a re-run or a restarted object.
   - chat_reports: one row per reporter and message, with a snapshot of the reported text so a report stays reviewable
     after the seven-day message retention has removed the original.
   - chat_gg: one "GG" per account and moment card.
   Everything here runs on the D1 interface and is exercised on node:sqlite, so the same statements run on the stand. */
import { CHAT } from './chat-config.js';
import { PROFILE_ORDINARY_SQL, PROFILE_DAILY_SQL } from './profile-run-totals.js';

const COLUMNS = 'id, channel, seq, nick, kind, text, payload, moment_key, filtered, gg, created_at';

export function messageId(channel, seq) { return channel + ':' + seq; }

/* One accepted player message and the per-channel cap. The cap delete runs in the same batch: at most CHAT.history
   rows of a channel survive, independent of the hourly age prune. */
export async function insertMessage(db, message) {
  const id = message.id || messageId(message.channel, message.seq);
  const stmts = [
    db.prepare(`INSERT INTO chat_messages(id, channel, seq, account_id, nick, kind, text, payload, moment_key, filtered, gg, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,0,?)`).bind(id, message.channel, message.seq, message.accountId || '', message.nick,
      message.kind || 'user', message.text || '', message.payload || '', message.momentKey || null, message.filtered ? 1 : 0, message.at),
    db.prepare('DELETE FROM chat_messages WHERE channel = ? AND seq <= ?').bind(message.channel, message.seq - CHAT.history)
  ];
  await db.batch(stmts);
  return id;
}

/* A server moment: the dedupe key and the message enter one batch. The partial unique index on moment_key turns a
   repeated key into a rolled-back batch instead of a second card; the caller treats that as "already published". */
export async function insertMoment(db, moment) {
  const id = messageId(moment.channel, moment.seq);
  const stmts = [
    db.prepare('INSERT INTO chat_moments(moment_key, channel, at) VALUES(?,?,?) ON CONFLICT(moment_key) DO NOTHING')
      .bind(moment.momentKey, moment.channel, moment.at),
    db.prepare(`INSERT INTO chat_messages(id, channel, seq, account_id, nick, kind, text, payload, moment_key, filtered, gg, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,0,0,?)`).bind(id, moment.channel, moment.seq, moment.accountId || '', moment.nick,
      'moment', '', JSON.stringify(moment.payload || {}), moment.momentKey, moment.at),
    db.prepare('DELETE FROM chat_messages WHERE channel = ? AND seq <= ?').bind(moment.channel, moment.seq - CHAT.history)
  ];
  try {
    await db.batch(stmts);
    return { inserted: true, id };
  } catch (e) {
    // The unique moment_key or a repeated (channel, seq): the card exists already, nothing was written.
    if (/UNIQUE|PRIMARY KEY|constraint/i.test(String(e && e.message))) return { inserted: false, id: null };
    throw e;
  }
}

/* Newest `limit` messages of a channel, oldest first. The public shape is built by the caller; account_id is not
   selected here at all. */
export async function recentMessages(db, channel, limit = CHAT.history) {
  const n = Math.max(1, Math.min(CHAT.history, Math.trunc(limit) || CHAT.readLimit));
  const rows = (await db.prepare(`SELECT ${COLUMNS} FROM chat_messages WHERE channel = ? ORDER BY seq DESC LIMIT ?`)
    .bind(channel, n).all()).results || [];
  return rows.reverse();
}

export async function messagesAfter(db, channel, after, limit = CHAT.readLimit) {
  const n = Math.max(1, Math.min(CHAT.readMax, Math.trunc(limit) || CHAT.readLimit));
  const rows = (await db.prepare(`SELECT ${COLUMNS} FROM chat_messages WHERE channel = ? AND seq > ? ORDER BY seq ASC LIMIT ?`)
    .bind(channel, after, n).all()).results || [];
  return rows;
}

export async function messageById(db, id) {
  return await db.prepare(`SELECT ${COLUMNS}, account_id FROM chat_messages WHERE id = ?`).bind(id).first();
}

/* Seven-day retention. The per-channel cap is enforced on insert; this removes the rest once an hour. */
export async function pruneMessages(db, now = Date.now()) {
  await db.prepare('DELETE FROM chat_messages WHERE created_at < ?').bind(now - CHAT.retainMs).run();
}

/* A report: one per reporter and message, with the evidence copied at report time.
   quota {since, max} (security review 1.44 F5): the rolling per-reporter budget is part of the INSERT itself, so parallel
   reports of distinct messages cannot all pass a count read first. Returns true (inserted), false (duplicate) or, with a
   quota, null when the budget refused it. One chat_reports table, so global and clan reports share the budget. */
export async function insertReport(db, { message, reporter, reason, now, quota = null }) {
  const values = [message.id, reporter, message.channel, reason, message.nick || '', String(message.text || '').slice(0, CHAT.maxChars), message.created_at || 0, now];
  const r = quota
    ? await db.prepare(`INSERT INTO chat_reports(message_id, reporter, channel, reason, message_nick, message_text, message_at, at)
      SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM chat_reports WHERE reporter = ? AND at >= ?) < ? ON CONFLICT(message_id, reporter) DO NOTHING`)
      .bind(...values, reporter, quota.since, quota.max).run()
    : await db.prepare(`INSERT INTO chat_reports(message_id, reporter, channel, reason, message_nick, message_text, message_at, at)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(message_id, reporter) DO NOTHING`)
    .bind(...values).run();
  if ((Number(r.meta && r.meta.changes) || 0) === 1) return true;
  if (!quota) return false;
  return await db.prepare('SELECT 1 AS d FROM chat_reports WHERE message_id = ? AND reporter = ?').bind(message.id, reporter).first() ? false : null;
}

export async function reportCount(db, reporter, since) {
  try {
    const row = await db.prepare('SELECT COUNT(*) AS n FROM chat_reports WHERE reporter = ? AND at >= ?').bind(reporter, since).first();
    return Number(row && row.n) || 0;
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return 0;
    throw e;
  }
}

/* One GG per account and card. The command answers the count after the attempt either way. */
export async function insertGg(db, { messageId: id, account, now }) {
  const r = await db.prepare('INSERT INTO chat_gg(message_id, account_id, at) VALUES(?,?,?) ON CONFLICT(message_id, account_id) DO NOTHING')
    .bind(id, account, now).run();
  const added = (Number(r.meta && r.meta.changes) || 0) === 1;
  if (added) await db.prepare('UPDATE chat_messages SET gg = gg + 1 WHERE id = ?').bind(id).run();
  const row = await db.prepare('SELECT gg FROM chat_messages WHERE id = ?').bind(id).first();
  return { added, count: Number(row && row.gg) || 0 };
}

/* Profile of a signed-in account: nick and the existing ban flag only. */
export async function chatProfile(db, uid) {
  if (!db || !uid) return null;
  try {
    return await db.prepare('SELECT nick, banned FROM players WHERE account_id = ?').bind(uid).first();
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return null;
    throw e;
  }
}

export async function runCount(db, uid) {
  try {
    const row = await db.prepare(PROFILE_ORDINARY_SQL).bind(uid).first();
    let daily = [];
    try { daily = (await db.prepare(PROFILE_DAILY_SQL).bind(uid).all()).results || []; }
    catch (error) { if (!/no such table/i.test(String(error && error.message))) throw error; }
    return (Number(row && row.runs) || 0) + (Number(daily[0]?.total) || 0);
  } catch (e) {
    if (/no such table/i.test(String(e && e.message))) return 0;
    throw e;
  }
}

/* Posting rights combine the public nick, ban and mute with the profile's completed-run totals.
   A missing optional table is treated as "no row" rather than an outage. */
export async function chatRights(db, uid, { avatars = false } = {}) {
  if (!db || !uid) return null;
  const avatarColumns = avatars ? ', p.avatar_dex, p.avatar_shiny, p.frame, p.avatar_art' : '';
  try {
    const row = await db.prepare(`SELECT p.nick AS nick, p.banned AS banned${avatarColumns},
        (SELECT value FROM site_flags WHERE key = 'chat_mute:' || p.account_id) AS mute
      FROM players p WHERE p.account_id = ?`).bind(uid).first();
    return row ? { ...row, runs: await runCount(db, uid) } : null;
  } catch (e) {
    if (avatars && /no such column: p\.(avatar_dex|avatar_shiny|frame|avatar_art)\b/i.test(String(e?.cause?.message || e?.message))) return chatRights(db, uid);
    if (!/no such table/i.test(String(e && e.message))) throw e;
    try {
      const row = await db.prepare('SELECT nick, banned FROM players WHERE account_id = ?').bind(uid).first();
      return row ? { ...row, runs: await runCount(db, uid) } : null;
    } catch (e2) {
      if (/no such table/i.test(String(e2 && e2.message))) return null;
      throw e2;
    }
  }
}

export function chatAvatarSnapshot(row) {
  if (!row) return null;
  return { d: row.avatar_dex, s: row.avatar_shiny === 1, f: row.frame ?? '', a: row.avatar_art ?? '' };
}

/* Same rule as isMuted, applied to the value chatRights already read. */
export function mutedValue(value, now = Date.now()) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '0' || raw.toLowerCase() === 'false') return false;
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    if (n === 0) return false;
    // A short number such as "1" is the simple flag; only a plausible epoch is treated as an expiry.
    return n >= 1e12 ? n > now : true;
  }
  try {
    const v = JSON.parse(raw);
    if (v && Number.isFinite(v.until)) return v.until > now;
  } catch { /* A non-JSON value means "muted". */ }
  return true;
}

/* Chat mute lives in the existing site_flags table, so the owner's admin tooling and SQL already reach it:
   key chat_mute:<account id>, value "1" (until unbanned), a future epoch in ms, or a JSON {"until": <ms>}. */
export async function isMuted(db, uid, now = Date.now()) {
  if (!db || !uid) return false;
  let row;
  try { row = await db.prepare("SELECT value FROM site_flags WHERE key = ?").bind('chat_mute:' + uid).first(); }
  catch (e) { if (/no such table/i.test(String(e && e.message))) return false; throw e; }
  if (!row) return false;
  const raw = String(row.value ?? '').trim();
  if (!raw || raw === '0' || raw.toLowerCase() === 'false') return false;
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    if (n === 0) return false;
    return n >= 1e12 ? n > now : true;
  }
  try {
    const v = JSON.parse(raw);
    if (v && Number.isFinite(v.until)) return v.until > now;
  } catch { /* A non-JSON value means "muted". */ }
  return true;
}
