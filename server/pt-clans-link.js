// Feature-owned G3 contract. Only the integrator calls this from the shared link handlers.
// Clan membership is independent of which save the player keeps. This module never
// reads CLANS_ENABLED: hiding the feature must not discard an existing membership.
const TABLES=Object.freeze(['clans','clan_members','clan_invites','clan_link_checks']);
export const CLAN_LINK_CONTRACT='CLANS-LINK-G3-20261025-v1';
const canonical=column=>`COALESCE((SELECT tg_id FROM account_links WHERE google_id=${column}),${column})`;
function pair(tg,web){
  if(!/^tg_[1-9]\d{0,19}$/.test(tg)||!/^google_[a-f0-9]{64}$/.test(web))throw new TypeError('clans:link-pair');
}
function installed(tables){
  if(!(tables instanceof Set))throw new TypeError('clans:link-tables');
  const count=TABLES.filter(t=>tables.has(t)).length;
  if(count!==0&&count!==TABLES.length)throw new Error('clans:link-schema');
  return count===TABLES.length;
}

// Read-only, per-request preflight after the shared handler has authenticated and
// validated the pair. An unmigrated database is an explicit no-op, not an exception.
export async function inspectClanLink(db,{tg,web,tables=null}){
  pair(tg,web);
  if(!tables)tables=new Set(((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results||[]).map(r=>r.name));
  if(!installed(tables))return {installed:false,both:false,tgCount:0,webCount:0};
  const r=await db.prepare(`WITH pair AS (SELECT ? AS tg,${canonical('?')} AS web)
    SELECT pair.tg=pair.web AS same,
      (SELECT COUNT(*) FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE c.archived_at IS NULL AND ${canonical('m.account_id')}=pair.tg) AS tg_count,
      (SELECT COUNT(*) FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE c.archived_at IS NULL AND ${canonical('m.account_id')}=pair.web) AS web_count FROM pair`).bind(tg,web,web).first();
  if(!r||r.tg_count>1||r.web_count>1)throw new Error('clans:identity-conflict');
  return {installed:true,both:!r.same&&r.tg_count>0&&r.web_count>0,tgCount:Number(r.tg_count),webCount:Number(r.web_count)};
}

export function clanLinkConflictResponse(){
  return new Response(JSON.stringify({error:'clan-both'}),{status:409,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
// Both peek and finish call this after their existing authenticated sides/already
// checks. It performs no writes. A null response lets the shared flow continue.
export async function clanLinkGate(db,pair){
  return (await inspectClanLink(db,pair)).both?clanLinkConflictResponse():null;
}

// PRE must precede account_links INSERT. POST must follow the complete existing
// shared list, in the SAME db.batch. Never run either part as a separate transaction.
export function clanLinkStatements(db,{tg,web,tables}){
  pair(tg,web);
  if(!installed(tables))return {before:[],after:[]};
  return {
    before:[db.prepare('INSERT INTO clan_link_checks(tg,web) VALUES(?,?)').bind(tg,web)],
    after:[
      // Preserve the same leader, renaming the identity only when it was the member
      // moved to the anchor. No member DELETE means no empty-clan archive trigger.
      db.prepare(`UPDATE clans SET leader_account=CASE WHEN leader_account IN
        (SELECT m.account_id FROM clan_members m WHERE m.clan_id=clans.id AND ${canonical('m.account_id')}=? AND m.account_id<>?)
        THEN ? ELSE leader_account END,revision=revision+1
        WHERE archived_at IS NULL AND id IN
        (SELECT m.clan_id FROM clan_members m WHERE ${canonical('m.account_id')}=? AND m.account_id<>?)`).bind(tg,tg,tg,tg,tg),
      db.prepare(`UPDATE clan_members SET account_id=? WHERE account_id<>? AND ${canonical('account_id')}=?
        AND EXISTS(SELECT 1 FROM clans WHERE id=clan_members.clan_id AND archived_at IS NULL)`).bind(tg,tg,tg),
      // Preserve every invite row. For duplicate open invites to the merged account,
      // keep the oldest (then smallest ID) open and close the others before renaming.
      db.prepare(`UPDATE clan_invites AS i SET status='closed' WHERE i.status='open' AND ${canonical('i.to_account')}=?
        AND EXISTS(SELECT 1 FROM clan_invites o WHERE o.clan_id=i.clan_id AND o.status='open' AND ${canonical('o.to_account')}=?
          AND (o.created_at<i.created_at OR (o.created_at=i.created_at AND o.id<i.id)))`).bind(tg,tg),
      db.prepare(`UPDATE clan_invites SET to_account=? WHERE to_account<>? AND ${canonical('to_account')}=?`).bind(tg,tg,tg),
      // Expansion receipts keep their owner: payer/opener/applicant follow the anchor. A (payer,key) collision aborts the link (fail closed).
      ...(tables.has('clan_expansion_contributions')?[
        db.prepare(`UPDATE clan_expansion_contributions SET payer=? WHERE payer<>? AND ${canonical('payer')}=?`).bind(tg,tg,tg),
        db.prepare(`UPDATE clan_expansion_refunds SET payer=? WHERE payer<>? AND ${canonical('payer')}=?`).bind(tg,tg,tg),
        db.prepare(`UPDATE clan_expansions SET opener=? WHERE opener<>? AND ${canonical('opener')}=?`).bind(tg,tg,tg)]:[]),
      ...(tables.has('clan_requests')?[db.prepare(`UPDATE clan_requests SET account_id=? WHERE account_id<>? AND ${canonical('account_id')}=? AND status<>'open'`).bind(tg,tg,tg),
        db.prepare(`UPDATE clan_requests SET status='closed' WHERE status='open' AND ${canonical('account_id')}=? AND account_id<>?`).bind(tg,tg)]:[])
    ]
  };
}

// The shared finish catch must check its existing sides(...).already result first;
// only a fresh rejected attempt maps this trigger error to HTTP 409 clan-both.
export const isClanLinkConflict=error=>/\bclans:clan-both\b/.test(String(error&&error.message));
