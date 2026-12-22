// Clans V2 block 2: member roster details (role, all-time points, join time) and the automatic leader handover.
// Gated by CLAN_MEMBERS_V2_ENABLED (default OFF). No save, currency or reward writes.
import { pointsSource } from './pt-clans-board.js';

export const clanMembersV2Enabled = env => String(env?.CLAN_MEMBERS_V2_ENABLED ?? '').trim().toLowerCase() === 'true';
export const HANDOVER_INACTIVE_MS = 7 * 86400000;
const canonical = column => `COALESCE((SELECT tg_id FROM account_links WHERE google_id=${column}),${column})`;
// Last server-side sign of life of one canonical account: players.last_seen (moved by /api/me, at most hourly)
// or its latest accepted run on any linked identity. Both are server timestamps; nothing comes from the client.
const activity = acc => `MAX(COALESCE((SELECT last_seen FROM players WHERE account_id=${acc}),0),
  COALESCE((SELECT MAX(created_at) FROM runs WHERE account_id=${acc} OR account_id IN (SELECT google_id FROM account_links WHERE tg_id=${acc})),0))`;

async function handoverInstalled(db) {
  return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='clan_leader_handovers'").first();
}

// All-time clan points per canonical member for one clan (same source as the clan board).
async function memberPoints(db, clanId) {
  const src = await pointsSource(db);
  if (!src) return new Map();
  const rows = (await db.prepare(`WITH ${src.sql} SELECT account_id,SUM(points) AS points FROM points_rows GROUP BY account_id`).bind(JSON.stringify([clanId])).all()).results || [];
  return new Map(rows.map(r => [r.account_id, Number(r.points) || 0]));
}

// Rule (spec B6, owner 17.11): when the leader has no login and no accepted run for 7 days, leadership moves to the officer
// with the most all-time clan points (tie: earliest joined, then account id); with no eligible officer, to the member chosen the
// same way. A successor must be active within the same 7 days and not banned, so leadership never moves to another absent player.
// One guarded batch: the UPDATE re-checks leader, revision and inactivity in SQL; the audit row exists only if this request won.
export async function maybeHandOver(db, { clanId, now }) {
  if (!await handoverInstalled(db)) return { moved: false };
  const cutoff = now - HANDOVER_INACTIVE_MS;
  const clan = await db.prepare(`SELECT id,leader_account,revision,${activity('clans.leader_account')} AS seen FROM clans WHERE id=? AND archived_at IS NULL`).bind(clanId).first();
  if (!clan || Number(clan.seen) >= cutoff) return { moved: false };
  const members = (await db.prepare(`SELECT m.account_id,${canonical('m.account_id')} AS canon,m.joined_at,m.is_officer,COALESCE(p.banned,0) AS banned,${activity(canonical('m.account_id'))} AS seen
    FROM clan_members m LEFT JOIN players p ON p.account_id=${canonical('m.account_id')} WHERE m.clan_id=? AND m.account_id<>?`).bind(clanId, clan.leader_account).all()).results || [];
  const points = await memberPoints(db, clanId);
  const eligible = members.filter(m => !m.banned && Number(m.seen) >= cutoff)
    .map(m => ({ ...m, points: points.get(m.canon) || 0 }))
    .sort((a, b) => (b.is_officer - a.is_officer) || (b.points - a.points) || (a.joined_at - b.joined_at) || (a.account_id < b.account_id ? -1 : 1));
  const to = eligible[0];
  if (!to) return { moved: false };
  const nonce = crypto.randomUUID(), c = to.canon;
  // Everything that makes the move valid is in the winning UPDATE: old leader, revision, archive, the old leader's inactivity
  // AND the successor's current membership, ban status and activity (a ban or departure between read and write moves nothing).
  // The audit INSERT runs only when that UPDATE changed a row (changes()=1, the statement right before it in this batch), and the
  // officer reset only when the audit row with this request's nonce exists. A losing request writes nothing and raises nothing.
  const r = await db.batch([
    db.prepare(`UPDATE clans SET leader_account=?,revision=revision+1 WHERE id=? AND leader_account=? AND revision=? AND archived_at IS NULL
      AND ${activity('clans.leader_account')}<?
      AND EXISTS(SELECT 1 FROM clan_members WHERE clan_id=clans.id AND account_id=?)
      AND COALESCE((SELECT banned FROM players WHERE account_id=?),0)=0
      AND ${activity('?')}>=?`).bind(to.account_id, clanId, clan.leader_account, clan.revision, cutoff, to.account_id, c, c, c, c, cutoff),
    db.prepare(`INSERT INTO clan_leader_handovers(clan_id,from_acc,to_acc,revision,reason,at,nonce)
      SELECT id,?,?,revision,'inactive-7d',?,? FROM clans WHERE changes()=1 AND id=? AND leader_account=? AND revision=?`).bind(clan.leader_account, to.account_id, now, nonce, clanId, to.account_id, clan.revision + 1),
    // The new leader leaves the officer list (a leader is not an officer); the old leader stays a member.
    db.prepare('UPDATE clan_members SET is_officer=0 WHERE clan_id=? AND account_id=? AND EXISTS(SELECT 1 FROM clan_leader_handovers WHERE nonce=?)').bind(clanId, to.account_id, nonce)
  ]);
  return { moved: !!(r[0]?.meta?.changes), to: to.account_id };
}

// Roster details for the Members tab: role, all-time points for this clan, join time.
export async function memberDetails(db, clanId) {
  const points = await memberPoints(db, clanId);
  const rows = (await db.prepare(`SELECT m.account_id,${canonical('m.account_id')} AS canon,m.joined_at,m.is_officer FROM clan_members m WHERE m.clan_id=?`).bind(clanId).all()).results || [];
  return new Map(rows.map(r => [r.account_id, { officer: r.is_officer === 1, joinedAt: r.joined_at, points: points.get(r.canon) || 0 }]));
}
