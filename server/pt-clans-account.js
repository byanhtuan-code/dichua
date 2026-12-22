// Authenticated native identity changes preserve clan lifetimes independently of the chosen save.
import { clanDepartureStatements } from './pt-clans-weekly.js';
import { passwordAlias } from './w3-11-password-session.js';

const REQUIRED = ['clans','clan_members','clan_invites','clan_link_checks'];
const WEEKLY = ['clan_week_meta','clan_member_spans','clan_week_seals','clan_week_roster','clan_week_runs','clan_run_outbox'];
const canonical = col => `COALESCE((SELECT tg_id FROM account_links WHERE google_id=${col}),${col})`;
const response = error => new Response(JSON.stringify({error}), {status:409,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});

async function inventory(db) {
  const tables = new Set(((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results || []).map(r=>r.name));
  const n=REQUIRED.filter(t=>tables.has(t)).length,w=WEEKLY.filter(t=>tables.has(t)).length;
  if ((!n && w) || (n && n!==REQUIRED.length) || (w && w!==WEEKLY.length)) throw Error('clans:account-schema');
  return {installed:n===REQUIRED.length,tables};
}

// Enumerate only predecessors of this authenticated identity, then validate each through the native resolver.
// Reverse edges alone are not ownership proof: conflicting native aliases are excluded by passwordAlias.
async function aliasCohort(db,account) {
  const cte=`WITH RECURSIVE edges(kind,source,target) AS (
    SELECT 'tg',google_id,tg_id FROM account_links UNION ALL SELECT 'password',source,target FROM password_aliases),
    cohort(account) AS (SELECT ? UNION SELECT e.source FROM edges e JOIN cohort c ON e.target=c.account)`;
  const snapshot=`${cte} SELECT json_group_array(json_array(kind,source,target)) AS value FROM (
    SELECT kind,source,target FROM edges WHERE source IN (SELECT account FROM cohort) ORDER BY kind,source,target)`;
  const before=(await db.prepare(snapshot).bind(account).first()).value;
  const names=(await db.prepare(`${cte} SELECT account FROM cohort ORDER BY account`).bind(account).all()).results||[];
  const accounts=[];
  for(const row of names)if(await passwordAlias(db,row.account)===account)accounts.push(row.account);
  if(!accounts.includes(account)||(await db.prepare(snapshot).bind(account).first()).value!==before)throw Error('clans:alias-changed');
  return {accounts,fence:db.prepare(`SELECT json(CASE WHEN (${snapshot})=? THEN 'true' ELSE 'clans:alias-changed' END)`).bind(account,before)};
}

// The password provider authenticated both canonical identities and fenced aliases in the same batch.
// Unlike the Telegram pair planner, no TG-only pair or save.created predicate establishes ownership here.
export async function clanProviderLinkStatements(db,{source,target}) {
  const {installed,tables}=await inventory(db);
  if (!installed) return {before:[],after:[]};
  const origin=await aliasCohort(db,source),destination=await aliasCohort(db,target);
  const sourceIds=JSON.stringify(origin.accounts),allIds=JSON.stringify([...new Set([...origin.accounts,...destination.accounts])]);
  const active = `SELECT CAST(m.membership_id AS TEXT) AS membership_id FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE c.archived_at IS NULL AND m.account_id IN (SELECT value FROM json_each(?))`;
  const rows=(await db.prepare(active).bind(allIds).all()).results || [];
  if (rows.length>1) return {error:response('clan-both')};
  const before=[origin.fence,destination.fence,db.prepare(`SELECT json(CASE WHEN (SELECT COUNT(*) FROM (${active}))<=1 THEN 'true' ELSE 'clans:clan-both' END)`).bind(allIds)];
  const after=[
    db.prepare('UPDATE clans SET leader_account=?,revision=revision+1 WHERE leader_account IN (SELECT value FROM json_each(?))').bind(target,sourceIds),
    // UPDATE retains membership_id and does not execute leave/join triggers.
    db.prepare('UPDATE clan_members SET account_id=? WHERE account_id IN (SELECT value FROM json_each(?))').bind(target,sourceIds),
    db.prepare(`UPDATE clan_invites AS i SET status='closed' WHERE i.status='open' AND i.to_account IN (SELECT value FROM json_each(?))
      AND EXISTS(SELECT 1 FROM clan_invites o WHERE o.clan_id=i.clan_id AND o.status='open' AND o.to_account IN (SELECT value FROM json_each(?))
        AND (o.created_at<i.created_at OR (o.created_at=i.created_at AND o.id<i.id)))`).bind(allIds,allIds),
    db.prepare('UPDATE clan_invites SET to_account=? WHERE to_account IN (SELECT value FROM json_each(?))').bind(target,sourceIds)
  ];
  if(tables.has('clan_expansion_contributions')){
    after.push(db.prepare('UPDATE clan_expansion_contributions SET payer=? WHERE payer IN (SELECT value FROM json_each(?))').bind(target,sourceIds),
      db.prepare('UPDATE clan_expansion_refunds SET payer=? WHERE payer IN (SELECT value FROM json_each(?))').bind(target,sourceIds),
      db.prepare('UPDATE clan_expansions SET opener=? WHERE opener IN (SELECT value FROM json_each(?))').bind(target,sourceIds));
  }
  // C0 outbox (column run_ref) keeps the RAW producer account across linking (Review A C0 A2): the drain resolves its owner.
  const c0Outbox=tables.has('clan_run_outbox')&&((await db.prepare('PRAGMA table_info(clan_run_outbox)').all()).results||[]).some(c=>c.name==='run_ref');
  for (const table of ['clan_member_spans','clan_week_roster','clan_week_runs',...(c0Outbox?[]:['clan_run_outbox']),'clan_run_points']) {
    // C0 keys (kind, run_ref, account_id): if both identities hold the same co-op run, the duplicate keeps its old account
    // instead of aborting the link batch (OR IGNORE); it is never counted twice because the clan total was written once per row.
    if(tables.has(table)) after.push(db.prepare(`UPDATE ${['clan_run_outbox','clan_run_points'].includes(table)?'OR IGNORE ':''}${table} SET account_id=? WHERE account_id IN (SELECT value FROM json_each(?))`).bind(target,sourceIds));
  }
  return {before,after};
}

// The trusted save DELETE hook runs after native origin/session checks and inside the save deletion batch.
export async function clanAccountDeleteStatements(db,account,now) {
  const {installed,tables}=await inventory(db);
  if (!installed) return [];
  // Deleting an account must not erase an escrow liability: refuse while any of its contributions is escrowed in an open campaign.
  if (tables.has('clan_expansion_contributions') && await db.prepare("SELECT 1 FROM clan_expansion_contributions WHERE state='escrowed' AND payer IN (?,COALESCE((SELECT google_id FROM account_links WHERE tg_id=?),?))").bind(account,account,account).first())return response('clan-escrow');
  const active=`SELECT CAST(m.membership_id AS TEXT) AS membership_id,m.clan_id,m.account_id,c.leader_account FROM clan_members m JOIN clans c ON c.id=m.clan_id
    WHERE c.archived_at IS NULL AND ${canonical('m.account_id')}=?`;
  const rows=(await db.prepare(active).bind(account).all()).results || [];
  if(rows.length>1)return response('clan-both');
  if(!rows.length)return [db.prepare(`SELECT json(CASE WHEN NOT EXISTS(${active}) THEN 'true' ELSE 'clans:membership-changed' END)`).bind(account)];
  const member=rows[0];
  const count=await db.prepare('SELECT COUNT(*) AS n FROM clan_members WHERE clan_id=?').bind(member.clan_id).first();
  if(member.account_id===member.leader_account && count.n>1)return response('leader-transfer');
  const history=await clanDepartureStatements(db,{clanId:member.clan_id,account,actor:member.account_id,now});
  return [
    db.prepare(`SELECT json(CASE WHEN (SELECT COUNT(*) FROM (${active}))=1 AND EXISTS(
      SELECT 1 FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE m.membership_id=? AND m.clan_id=? AND c.archived_at IS NULL
        AND ${canonical('m.account_id')}=? AND (c.leader_account<>m.account_id OR (SELECT COUNT(*) FROM clan_members WHERE clan_id=c.id)=1))
      THEN 'true' ELSE 'clans:membership-changed' END)`).bind(account,member.membership_id,member.clan_id,account),
    ...history,
    db.prepare('DELETE FROM clan_members WHERE membership_id=?').bind(member.membership_id),
    db.prepare('UPDATE clans SET archived_at=? WHERE id=? AND archived_at IS NOT NULL').bind(now,member.clan_id)
  ];
}
