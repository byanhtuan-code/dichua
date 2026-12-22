// Clan membership, weekly views and authenticated clan-chat admission. No save or currency writes.
import { json, soft, body, gameContext, playerRow, dbError } from './pt-game.js';
import { linkedAccount } from './pt-cloud.js';
import { nickProblem } from './nick.js';
import { socialEnabled, socialAllowed } from './social-access.js';
import { clanDepartureStatements,clanWeeklyView,drainClanRunReceipts } from './pt-clans-weekly.js';
import { CHAT, chatEnabled, chatAvatars, postReason, chatModBot } from './chat-config.js';
import { expansionConfig, handleExpansion, expansionRefundPlan, expansionAssert } from './pt-clans-expansion.js';
import { clanBoardEnabled, clanAllTimeBoard, clanDirectory, directoryQuery, pointsSource } from './pt-clans-board.js';
import { clanMembersV2Enabled, maybeHandOver, memberDetails } from './pt-clans-members.js';
import { clanFoundingV2Enabled, clanCapacityV2Enabled, foundClan, foundingReplay, foundingStatus, capacityV2Installed, expansionConfigV2, CLAN_CAPACITY_V2 } from './pt-clans-founding.js';
import { clanRules, CLAN_POINTS } from './pt-clans-rules.js';
import { identityInstalled, identityFields, tagTaken, isTagConflict } from './pt-clans-identity.js';
import { clanRecords } from './pt-clans-records.js';
import { clanProgressEnabled, clanProgress, countedXp, levelFor } from './pt-clans-progress.js';
import { chatRights, chatAvatarSnapshot, mutedValue, runCount, messageById, reportCount, insertReport } from './chat-store.js';

export const CLAN_ICONS = Object.freeze(['flame','wave','leaf','bolt','star','crown','moon','sun','paw','fang','anchor','eye']);
// Owner decision 14.11: +5 seats per step, prices 5k/8k/12k/15k are DRAFT playtest knobs (not final); step 1 is leader-payable, steps 2-4 pool-only.
// Changing these placeholders alone must not enable spending: the atomic economy path needs level-A review.
export const CLAN_EXPANSION_DRAFT = Object.freeze({ initialCapacity:20, maxCapacity:40, capacityStep:5, dustPrices:Object.freeze([5000,8000,12000,15000]), poolOnlyFromStep:1, version:1 });
const canonical = column => `COALESCE((SELECT tg_id FROM account_links WHERE google_id=${column}),${column})`;
const memberMatch = `${canonical('m.account_id')}=?`;
const changes = r => Number(r && r.meta && r.meta.changes) || 0;
const id = () => crypto.randomUUID();
// Security review 1.44 F2: rolling churn budgets, DRAFT values for the owner. Each is checked inside the same INSERT
// that reserves the attempt or creates the row, so parallel requests cannot overshoot. Creation uses the immutable
// actor journal, never mutable clan leadership; terminal requests and invites retain their rolling attribution.
export const CLAN_CHURN = Object.freeze({ windowMs:24*60*60*1000, createMax:2, applyMax:10, applyPerClanMax:3, inviteMax:30, inviteTargetMax:30 });
// Persistent attempt attribution survives leadership transfer, archival and account linking. V2 founding charges
// after its pre-write validation; failures that reach its write path consume admission. No new schema is required.
async function chargeChurn(db, account, kind, max, now) {
  const k='clans:'+kind;
  const r=await db.batch([
    db.prepare('DELETE FROM attempts WHERE account_id IN (SELECT ? UNION SELECT google_id FROM account_links WHERE tg_id=?) AND kind=? AND at<=?').bind(account,account,k,now-CLAN_CHURN.windowMs),
    db.prepare(`INSERT INTO attempts(account_id,kind,at) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM attempts WHERE ${canonical('account_id')}=? AND kind=? AND at>?)<?`).bind(account,k,now,account,k,now-CLAN_CHURN.windowMs,max)
  ]);
  return changes(r[1])===1;
}
// Archived clan names remain reserved deliberately; no existing clan is deleted or renamed. Terminal requests and
// invitations are retained for seven days, beyond the full rolling budget window. Open records are never pruned.
async function pruneChurn(db, account, own, x, now) {
  const cutoff=now-7*CLAN_CHURN.windowMs;
  await db.batch([
    db.prepare(`DELETE FROM clan_invites WHERE status<>'open' AND created_at<? AND (${canonical('to_account')}=? OR clan_id=?)`).bind(cutoff,account,own?.clan_id||''),
    ...(x?[db.prepare(`DELETE FROM clan_requests WHERE status<>'open' AND created_at<? AND ${canonical('account_id')}=?`).bind(cutoff,account)]:[])
  ]);
}
export const JOIN_MODES = Object.freeze(['open','request','closed']);
// Migration 0028 (capacity, join modes, expansion tables) is detected once per database; without it the 12-member invite-only behaviour stays.
const schemaSeen = new WeakMap();
async function expansionSchema(db) {
  if (schemaSeen.get(db)) return true;
  const cols = (await db.prepare('PRAGMA table_info(clans)').all()).results || [];
  const ok = cols.some(c => c.name==='capacity') && cols.some(c => c.name==='join_mode');
  if (ok && typeof db==='object') schemaSeen.set(db,true);
  return ok;
}

async function membership(db, account, x=false) {
  // Explicit native lifetime column fails closed on an old prototype schema. TEXT preserves full SQLite integer precision.
  const rows = (await db.prepare(`SELECT CAST(m.membership_id AS TEXT) AS membership_id,m.account_id,m.clan_id,m.joined_at,c.name,c.icon,c.leader_account,c.revision${x?',m.is_officer,c.capacity,c.join_mode':''} FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE ${memberMatch} AND c.archived_at IS NULL`).bind(account).all()).results || [];
  // Linking two pre-existing memberships needs an explicit shared lifecycle decision.
  // Refuse instead of exposing two clans or silently choosing a discarded account.
  return rows.length > 1 ? { conflict: true } : rows[0] || null;
}

async function view(db, account, own, x=false, draft=CLAN_EXPANSION_DRAFT, v2=false, cap2=false, ident=false) {
  const incoming = (await db.prepare(`SELECT i.id,c.name,c.icon FROM clan_invites i JOIN clans c ON c.id=i.clan_id
    WHERE ${canonical('i.to_account')}=? AND i.status='open' AND c.archived_at IS NULL ORDER BY i.created_at DESC,i.id LIMIT 50`).bind(account).all()).results || [];
  if (!own) return { ok:true, enabled:true, max:cap2?CLAN_CAPACITY_V2.initialCapacity:x?20:12, icons:CLAN_ICONS, clan:null, incoming };
  const rows = (await db.prepare(`SELECT m.account_id,m.joined_at,p.nick FROM clan_members m LEFT JOIN players p ON p.account_id=${canonical('m.account_id')} WHERE m.clan_id=? ORDER BY m.joined_at,m.account_id`).bind(own.clan_id).all()).results || [];
  const members = [];
  const details = v2 && x ? await memberDetails(db,own.clan_id) : null;
  for (const row of rows) { const d=details?.get(row.account_id);
    members.push({ nick:row.nick || null, leader:row.account_id===own.leader_account, mine:(await linkedAccount(db,row.account_id))===account,
      ...(d?{ officer:d.officer&&row.account_id!==own.leader_account, points:d.points, joinedAt:d.joinedAt }:{}) }); }
  const leader = own.account_id===own.leader_account;
  const outgoing = leader ? (await db.prepare(`SELECT i.id,p.nick FROM clan_invites i LEFT JOIN players p ON p.account_id=${canonical('i.to_account')} WHERE i.clan_id=? AND i.status='open' ORDER BY i.created_at DESC,i.id LIMIT 50`).bind(own.clan_id).all()).results || [] : [];
  const manager = leader || (x && own.is_officer===1);
  // Identity (spec B4) for the in-clan edit screen prefill: only with CLAN_FOUNDING_V2_ENABLED + migration 0036.
  const idRow = ident ? await db.prepare('SELECT tag,description FROM clans WHERE id=?').bind(own.clan_id).first() : null;
  const requests = x && manager ? (await db.prepare(`SELECT r.id,p.nick FROM clan_requests r LEFT JOIN players p ON p.account_id=${canonical('r.account_id')} WHERE r.clan_id=? AND r.status='open' ORDER BY r.created_at,r.id LIMIT 50`).bind(own.clan_id).all()).results || [] : [];
  return { ok:true, enabled:true, max:x?own.capacity:12, icons:CLAN_ICONS, incoming, chatMembership:own.clan_id+':'+own.membership_id+':'+own.revision,
    expansionSchedule:cap2?expansionConfigV2({...CLAN_CAPACITY_V2,approved:true}):expansionConfig({expansion:draft}),
    clan:{ name:own.name, icon:own.icon, revision:own.revision, leader, members, outgoing, ...(x?{ joinMode:own.join_mode, officer:own.is_officer===1, requests }:{}),
      ...(idRow?{ tag:idRow.tag||null, description:idRow.description||null }:{}) } };
}

// All routes share the same entry so the disabled gate precedes every DB/session access.
export async function handleClans(request, env, { now=Date.now(), cfg=null, expansion=CLAN_EXPANSION_DRAFT }={}) {
  if (!socialEnabled(env,'CLANS')) return json(200,{ok:false,disabled:true});
  try {
    const route = new URL(request.url).pathname.replace(/^\/api\/clans\/?/,'').replace(/\/$/,'');
    if (request.method!=='GET' && request.method!=='POST') return json(405,{error:'method'});
    // Fail closed without reading sessions, saves or D1 while the DRAFT economy path is unimplemented.
    const expansionRoute = route==='expansion' || ['expansion/open','expansion/contribute','expansion/cancel'].includes(route);
    // API gate: closed unless server code supplies a valid price/step AND CLANS_EXPANSION_ENABLED=true. Never client/env-priced.
    const xcfg = String(env.CLANS_EXPANSION_ENABLED||'').toLowerCase()==='true' ? expansionConfig({expansion}) : null;
    if (expansionRoute && !xcfg) return json(503,{ok:false,error:'expansion-draft',draft:true});
    if (request.method==='GET' && route && !['state','week','board','chat','directory','expansion','records','progress'].includes(route)) return json(404,{error:'route'});
    if (expansionRoute && (request.method==='GET')!==(route==='expansion')) return json(405,{error:'method'});
    // Review A R1: progress OFF is inert - 404 before any session, schema or D1 access (CLAN_PROGRESS_ENABLED default OFF).
    if (route==='progress' && !clanProgressEnabled(env)) return json(404,{error:'route'});
    const c = await gameContext(request,env,now,cfg); if (c.error) return c.error;
    const { db,account } = c;
    if (!account) return json(401,{error:'signed-out'});
    if (!await socialAllowed(env,'CLANS',account)) return json(403,{error:'access-denied',disabled:true,clear:true});
    if (['chat','chat-report'].includes(route) && !await socialAllowed(env,'CHAT',account)) return json(403,{error:'access-denied',disabled:true,clear:true});
    const me = await playerRow(db,account);
    if (!me) return soft('no-nick');
    if (me.banned) return soft('banned');
    const x = await expansionSchema(db);
    if (expansionRoute && !x) return json(503,{ok:false,error:'expansion-draft',draft:true});
    // Capacity v2 (migration 0034) is server behaviour ONLY with CLAN_CAPACITY_V2_ENABLED=true (default OFF, Review A F2): with the flag
    // off, a database migrated by 0034 answers exactly like base on the same data (v1 schedule text, closed expansion without
    // CLANS_EXPANSION_ENABLED). Spending on the v2 schedule also needs the owner-approved price (CLAN_CAPACITY_V2.approved).
    const cap2 = x && clanCapacityV2Enabled(env) && await capacityV2Installed(db);
    if (cap2 && expansionRoute && route!=='expansion' && !expansionConfigV2()) return json(503,{ok:false,error:'expansion-draft',draft:true});
    let own = await membership(db,account,x);
    const membersV2 = clanMembersV2Enabled(env);
    // CLAN_MEMBERS_V2_ENABLED: every state read may run the guarded 7-day inactivity handover for the reader's clan first.
    if (membersV2 && x && own && !own.conflict && request.method==='GET' && (!route || route==='state')) {
      await maybeHandOver(db,{clanId:own.clan_id,now});
      // Re-read after every attempt: a request that lost to another handover or a manual transfer still answers the fresh state.
      own = await membership(db,account,x);
    }
    if (own && own.conflict) return soft('identity-conflict');
    if(route==='chat-report' && request.method==='POST') {
      if(!own||!chatEnabled(env))return json(403,{error:'no-clan',clear:true});
      const b=await body(request,2048);if(!b||!CHAT.reportReasons.includes(b.reason))return json(400,{error:'bad-reason'});
      const message=typeof b.id==='string'?await messageById(db,b.id):null;
      if(!message||message.channel!=='clan:'+own.clan_id)return json(404,{error:'not-found'});
      if(message.created_at<now-CHAT.reportMaxAgeMs)return json(410,{error:'too-old'});
      if(message.account_id===account)return json(409,{error:'self-report'});
      if(await reportCount(db,account,now-3600000)>=CHAT.reportsPerHour)return json(429,{error:'rate'});
      const inserted=await insertReport(db,{message,reporter:account,reason:b.reason,now,quota:{since:now-3600000,max:CHAT.reportsPerHour}});
      if(inserted===null)return json(429,{error:'rate'});
      return json(200,{ok:true,duplicate:!inserted});
    }
    if (route==='chat') {
      if (!own || !chatEnabled(env)) return json(403,{error:'no-clan',clear:true});
      const url=new URL(request.url), channel='clan:'+own.clan_id;
      const stamp=own.clan_id+':'+own.membership_id+':'+own.revision;
      const avatars=chatAvatars(env);
      const call=async(action,payload)=>env.CHAT_HUB.get(env.CHAT_HUB.idFromName(CHAT.hubName))
        .fetch('https://service.invalid/'+action,{method:'POST',body:JSON.stringify({uid:account,...payload,channel,clan:true,clanMembershipId:own.membership_id,...(avatars?{avatars:true}:{})})});
      let response;
      if (request.method==='GET') {
        const after=url.searchParams.has('after')?Number(url.searchParams.get('after')):null;
        if(after!==null&&(!Number.isSafeInteger(after)||after<0))return json(400,{error:'bad-body'});
        // A membership epoch change always starts with a full channel read, never the previous clan's cursor.
        response=await call('read',{after:url.searchParams.get('membership')===stamp?after:null});
      } else {
        const b=await body(request,2048);if(!b)return json(400,{error:'bad-body'});
        if(b.membership!==stamp)return json(409,{error:'membership-changed',clear:true});
        const rights=await chatRights(db,account,{avatars});
        const runs=rights?.runs===undefined?await runCount(db,account):Number(rights.runs)||0;
        const reason=postReason({uid:account,profile:rights?{nick:rights.nick,banned:!!rights.banned,muted:mutedValue(rights.mute)}:null,runs});
        if(reason)return json(403,{error:reason});
        response=await call('post',{uid:account,nick:me.nick,text:b.text,modBot:chatModBot(env),...(avatars?{av:chatAvatarSnapshot(rights)}:{})});
      }
      const result=await response.json();
      // Revalidate after awaiting the hub: a concurrent kick/link must not release history to an old identity.
      const canonicalNow=await linkedAccount(db,account), current=await membership(db,canonicalNow);
      const playerNow=await playerRow(db,canonicalNow);
      if(!await socialAllowed(env,'CLANS',account)||!await socialAllowed(env,'CHAT',account)||!playerNow||playerNow.banned||canonicalNow!==account||!current||current.conflict||current.clan_id!==own.clan_id||current.membership_id!==own.membership_id||current.joined_at!==own.joined_at||current.revision!==own.revision)
        return json(403,{error:'membership-changed',clear:true});
      return json(response.status,{...result,membership:stamp});
    }
    if (request.method==='GET') {
      if (route==='expansion') return cap2&&!expansionConfigV2() ? json(503,{ok:false,error:'expansion-draft',draft:true}) : handleExpansion({db,account,own,route,method:'GET',now,config:cap2?expansionConfigV2():xcfg});
      const boardOn=clanBoardEnabled(env),foundingOn=clanFoundingV2Enabled(env);
      // The rules text names what this database actually scores: per-run points once 0032 is applied; before it no points at all.
      const pointsLive=boardOn&&(await pointsSource(db))?.mode==='runs',progressOn=clanProgressEnabled(env);
      if (route==='directory') { if (!(boardOn&&x)) return directory(db,x);
        const q=directoryQuery(new URL(request.url),progressOn); if (q.error) return json(400,{ok:false,error:q.error});
        return json(200,await clanDirectory(db,{...q,levels:progressOn})); }
      // Main tab progress (spec B5/B8): own clan only, CLAN_PROGRESS_ENABLED; the caller's pending receipts are drained first.
      if (route==='progress') { if (!clanProgressEnabled(env)) return json(404,{error:'route'}); if (!own||own.conflict) return soft('no-clan');
        try { await drainClanRunReceipts(env,{account}); } catch { /* durable outbox retries later */ }
        return json(200,await clanProgress(db,{clanId:own.clan_id,account,now})); }
      // Records tab (spec B7): own clan only, CLAN_BOARD_ENABLED; without 0032 records is null.
      if (route==='records') { if (!boardOn) return json(404,{error:'route'}); if (!own||own.conflict) return soft('no-clan');
        return json(200,await clanRecords(db,own.clan_id)); }
      // CLAN_BOARD_ENABLED: ?scope=all answers the all-time board (owner 17.11: no seasons yet). Without the flag the weekly view stays.
      if (route==='board' && boardOn && new URL(request.url).searchParams.get('scope')==='all') return json(200,await clanAllTimeBoard(env,{account,clanId:own?.clan_id||null,levels:clanProgressEnabled(env)}));
      return json(200,['week','board'].includes(route)?await clanWeeklyView(env,{account,clanId:own?.clan_id||null,now}):{...await view(db,account,own,x,expansion,membersV2,cap2,foundingOn&&!!own&&await identityInstalled(db)),...(foundingOn&&!own?{founding:await foundingStatus(db,account)}:{}),
        ...(progressOn&&own&&pointsLive?{level:await countedXp(db,own.clan_id).then(xp=>xp===null?null:levelFor(xp)?.level??null)}:{}),
        // Flags OFF: no extra field, the state answer is the base answer. The rules summary feeds the How clans work text.
        // CLAN_PROGRESS_ENABLED adds features.progress only when on (OFF: identical answer).
        ...(boardOn||membersV2||foundingOn||progressOn?{features:{...(boardOn?{board:true,...(own?{records:true}:{})}:{}),...(membersV2?{members:true}:{}),...(foundingOn?{founding:true}:{}),...(progressOn?{progress:true}:{})},...(boardOn?{rules:clanRules({cap2,v1:x&&!cap2?xcfg:null,membersV2,founding:foundingOn,points:pointsLive?CLAN_POINTS:{...CLAN_POINTS,approved:false}})}:{})}:{})});
    }
    const b = await body(request,2048); if (!b) return json(400,{error:'bad-body'});
    if (expansionRoute) return handleExpansion({db,account,own,route,method:'POST',request,body:b,now,config:cap2?expansionConfigV2():xcfg});
    if (['create','apply','invite'].includes(route)) await pruneChurn(db,account,own,x,now);
    if (route==='create') {
      // CLAN_FOUNDING_V2_ENABLED: an identical retry answers its stored receipt even though the caller is now a member.
      if (clanFoundingV2Enabled(env) && own) { const r=await foundingReplay(db,{account,body:b}); if (r) return r; }
      if (own) return soft('member');
      const problem = nickProblem(b.name); if (problem) return soft('name-'+problem);
      if (!CLAN_ICONS.includes(b.icon)) return soft('icon');
      const founding=clanFoundingV2Enabled(env);
      // Validate identity before consuming creation admission, preserving the existing field-error contract.
      let identity=null;
      if (founding && await identityInstalled(db)) { identity=identityFields(b); if (identity.error) return soft(identity.error); if (await tagTaken(db,identity.tag)) return soft('tag-taken'); }
      // CLAN_FOUNDING_V2_ENABLED: 5000 dust + 7 different days, debit + receipt + clan in one batch (server/pt-clans-founding.js).
      if (founding) {
        // Identity (spec B4, migration 0036): optional tag/description, requirements only 0. Without 0036 the fields are ignored.
        return await foundClan(db,{account,body:b,now,identity,admit:()=>chargeChurn(db,account,'create',CLAN_CHURN.createMax,now)});
      }
      if (!await chargeChurn(db,account,'create',CLAN_CHURN.createMax,now)) return soft('rate');
      const clan=id();
      const r=await db.batch([
        db.prepare('INSERT INTO clans(id,name,icon,leader_account,created_at) VALUES(?,?,?,?,?)')
          .bind(clan,b.name,b.icon,account,now),
        db.prepare('INSERT INTO clan_members(account_id,clan_id,joined_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM clans WHERE id=?)').bind(account,clan,now,clan)
      ]);
      return changes(r[0]) ? json(200,{ok:true}) : soft('rate');
    }
    if (route==='accept' || route==='join' || route==='decline') {
      if (typeof b.id!=='string' || b.id.length>64) return soft('invite');
      if (route==='decline') {
        const r=await db.prepare(`UPDATE clan_invites SET status='declined' WHERE id=? AND ${canonical('to_account')}=? AND status='open'`).bind(b.id,account).run();
        return changes(r) ? json(200,{ok:true}) : soft('closed');
      }
      if (own) return soft('member');
      const r=await db.batch([
        db.prepare(`INSERT INTO clan_members(account_id,clan_id,joined_at) SELECT ?,i.clan_id,? FROM clan_invites i JOIN clans c ON c.id=i.clan_id
          WHERE i.id=? AND ${canonical('i.to_account')}=? AND i.status='open' AND c.archived_at IS NULL`).bind(account,now,b.id,account),
        db.prepare(`UPDATE clan_invites SET status='accepted' WHERE id=? AND EXISTS(SELECT 1 FROM clan_members WHERE account_id=? AND clan_id=clan_invites.clan_id)`).bind(b.id,account),
        db.prepare(`UPDATE clan_invites SET status='closed' WHERE ${canonical('to_account')}=? AND status='open' AND EXISTS(SELECT 1 FROM clan_members WHERE account_id=?)`).bind(account,account)
      ]);
      return changes(r[0]) ? json(200,{ok:true}) : soft('closed');
    }
    if (x && ['enter','apply','cancel-request'].includes(route)) {
      if (route==='cancel-request') {
        if (typeof b.id!=='string' || b.id.length>64) return soft('request');
        const r=await db.prepare(`UPDATE clan_requests SET status='cancelled' WHERE id=? AND ${canonical('account_id')}=? AND status='open'`).bind(b.id,account).run();
        return changes(r) ? json(200,{ok:true}) : soft('closed');
      }
      if (typeof b.clan!=='string' || b.clan.length>64) return soft('clan');
      if (own) return soft('member');
      if (route==='enter') {
        // Capacity and one-clan-per-account are enforced by the clan_members trigger inside this same statement.
        const r=await db.batch([
          db.prepare("INSERT INTO clan_members(account_id,clan_id,joined_at) SELECT ?,c.id,? FROM clans c WHERE c.id=? AND c.join_mode='open' AND c.archived_at IS NULL").bind(account,now,b.clan),
          db.prepare(`UPDATE clan_invites SET status='closed' WHERE ${canonical('to_account')}=? AND status='open' AND EXISTS(SELECT 1 FROM clan_members WHERE account_id=?)`).bind(account,account)
        ]);
        return changes(r[0]) ? json(200,{ok:true}) : soft('closed');
      }
      const r=await db.prepare(`INSERT INTO clan_requests(id,clan_id,account_id,created_at,status) SELECT ?,c.id,?,?,'open' FROM clans c
        WHERE c.id=? AND c.join_mode='request' AND c.archived_at IS NULL AND (SELECT COUNT(*) FROM clan_members WHERE clan_id=c.id)<c.capacity
        AND NOT EXISTS(SELECT 1 FROM clan_members m WHERE ${memberMatch})
        AND (SELECT COUNT(*) FROM clan_requests WHERE ${canonical('account_id')}=? AND created_at>?)<?
        AND (SELECT COUNT(*) FROM clan_requests WHERE ${canonical('account_id')}=? AND clan_id=c.id AND created_at>?)<?`)
        .bind(id(),account,now,b.clan,account,account,now-CLAN_CHURN.windowMs,CLAN_CHURN.applyMax,account,now-CLAN_CHURN.windowMs,CLAN_CHURN.applyPerClanMax).run();
      if (changes(r)) return json(200,{ok:true});
      const used=await db.prepare(`SELECT COUNT(*) AS n,SUM(clan_id=?) AS mine FROM clan_requests WHERE ${canonical('account_id')}=? AND created_at>?`).bind(b.clan,account,now-CLAN_CHURN.windowMs).first();
      return soft(Number(used?.n)>=CLAN_CHURN.applyMax||Number(used?.mine)>=CLAN_CHURN.applyPerClanMax ? 'rate' : 'request-unavailable');
    }
    if (!own) return soft('no-clan');
    // Identity edit (spec B4, Review A F3): leader only, CLAN_FOUNDING_V2_ENABLED + migration 0036. Guarded UPDATE on the live clan
    // and its leader; the unique index decides a concurrent tag claim (mapped to tag-taken below).
    if (route==='identity') {
      if (!clanFoundingV2Enabled(env) || !await identityInstalled(db)) return json(404,{error:'route'});
      if (own.leader_account!==own.account_id) return soft('leader-only');
      const f=identityFields(b); if (f.error) return soft(f.error);
      if (await tagTaken(db,f.tag,own.clan_id)) return soft('tag-taken');
      const r=await db.prepare('UPDATE clans SET tag=?,description=? WHERE id=? AND leader_account=? AND archived_at IS NULL').bind(f.tag,f.description,own.clan_id,own.account_id).run();
      return changes(r) ? json(200,{ok:true}) : soft('stale');
    }
    if (x && ['approve','reject','mode'].includes(route)) {
      const leaderNow=own.leader_account===own.account_id;
      if (route==='mode') {
        if (!leaderNow) return soft('leader-only');
        if (!JOIN_MODES.includes(b.mode)) return soft('mode');
        // Pending applications cannot outlive the request mode: closed in the same batch as the switch.
        const r=await db.batch([
          db.prepare('UPDATE clans SET join_mode=? WHERE id=? AND leader_account=? AND archived_at IS NULL').bind(b.mode,own.clan_id,own.account_id),
          db.prepare("UPDATE clan_requests SET status='closed' WHERE clan_id=? AND status='open' AND EXISTS(SELECT 1 FROM clans WHERE id=? AND join_mode<>'request')").bind(own.clan_id,own.clan_id)
        ]);
        return changes(r[0]) ? json(200,{ok:true}) : soft('stale');
      }
      if (!leaderNow && own.is_officer!==1) return soft('leader-only');
      if (typeof b.id!=='string' || b.id.length>64) return soft('request');
      const manager=`EXISTS(SELECT 1 FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE m.clan_id=? AND m.account_id=? AND c.archived_at IS NULL AND (m.is_officer=1 OR c.leader_account=m.account_id))`;
      if (route==='reject') {
        const r=await db.prepare(`UPDATE clan_requests SET status='declined' WHERE id=? AND clan_id=? AND status='open' AND ${manager}`).bind(b.id,own.clan_id,own.clan_id,own.account_id).run();
        return changes(r) ? json(200,{ok:true}) : soft('closed');
      }
      const nonce=id();
      // The decision nonce makes the INSERT depend on THIS request winning the open->approved transition (two approvals: one winner).
      const r=await db.batch([
        db.prepare(`UPDATE clan_requests SET status='approved',decision_nonce=? WHERE id=? AND clan_id=? AND status='open'
          AND EXISTS(SELECT 1 FROM clans c WHERE c.id=clan_requests.clan_id AND c.join_mode='request' AND c.archived_at IS NULL) AND ${manager}`).bind(nonce,b.id,own.clan_id,own.clan_id,own.account_id),
        db.prepare('INSERT INTO clan_members(account_id,clan_id,joined_at) SELECT r.account_id,r.clan_id,? FROM clan_requests r WHERE r.id=? AND r.decision_nonce=?').bind(now,b.id,nonce)
      ]);
      return changes(r[0]) && changes(r[1]) ? json(200,{ok:true}) : soft('closed');
    }
    if (route==='leave' || route==='archive') {
      if(route==='archive' && (own.leader_account!==own.account_id || Number((await db.prepare('SELECT COUNT(*) AS n FROM clan_members WHERE clan_id=?').bind(own.clan_id).first()).n)!==1))
        return soft('leader-transfer');
      const history=await clanDepartureStatements(db,{clanId:own.clan_id,account,actor:own.account_id,now});
      // Archiving refunds an open expansion campaign in the same batch (every escrowed receipt returns to its payer).
      let plan=[];
      // Security review 1.44 F4: only a departure that empties the clan settles it. The plan asserts the actor is still the
      // live leader at batch time, and the batch aborts unless the membership DELETE below actually removed the actor.
      if (x && own.leader_account===own.account_id && Number((await db.prepare('SELECT COUNT(*) AS n FROM clan_members WHERE clan_id=?').bind(own.clan_id).first()).n)===1) {
        const open=await db.prepare("SELECT id FROM clan_expansions WHERE clan_id=? AND state='open'").bind(own.clan_id).first();
        if (open) { const p=await expansionRefundPlan(db,{campaignId:open.id,state:'cancelled',reason:'archived',now,authority:{clanId:own.clan_id,leader:own.account_id}}); if (p.blocked) return soft('refund-blocked'); plan=p.statements; }
      }
      const r=await db.batch([
        ...plan,
        ...history,
        db.prepare(`DELETE FROM clan_members WHERE account_id=? AND clan_id=? AND EXISTS(SELECT 1 FROM clans c WHERE c.id=? AND c.archived_at IS NULL
          AND (c.leader_account<>? OR (SELECT COUNT(*) FROM clan_members WHERE clan_id=c.id)=1))`).bind(own.account_id,own.clan_id,own.clan_id,own.account_id),
        ...(plan.length?[expansionAssert(db,'changes()=1','settle-departure')]:[]),
        db.prepare('UPDATE clans SET archived_at=? WHERE id=? AND archived_at IS NOT NULL').bind(now,own.clan_id)
      ]);
      return changes(r[plan.length+history.length]) ? json(200,{ok:true}) : soft('leader-transfer');
    }
    if (!['invite','kick','transfer',...(x?['officer']:[])].includes(route)) return json(404,{error:'route'});
    if (own.leader_account!==own.account_id) return soft('leader-only');
    if (typeof b.nick!=='string' || b.nick.length>32) return soft('no-player');
    const p=await db.prepare('SELECT account_id,banned FROM players WHERE nick=?').bind(b.nick).first();
    if (!p) return soft('no-player');
    const target=await linkedAccount(db,p.account_id);
    if (target===account) return soft('self');
    if (route==='invite') {
      if (!await chargeChurn(db,account,'invite',CLAN_CHURN.inviteMax,now)) return soft('rate');
      const targetPlayer=await playerRow(db,target);
      if (!targetPlayer || targetPlayer.banned) return soft('banned');
      const r=await db.batch([
        db.prepare('DELETE FROM attempts WHERE account_id IN (SELECT ? UNION SELECT google_id FROM account_links WHERE tg_id=?) AND kind=? AND at<=?').bind(target,target,'clans:invite-target',now-CLAN_CHURN.windowMs),
        db.prepare(`INSERT OR IGNORE INTO clan_invites(id,clan_id,to_account,created_at,status)
        SELECT ?,c.id,?,?,'open' FROM clans c WHERE c.id=? AND c.leader_account=? AND c.archived_at IS NULL
        AND (SELECT COUNT(*) FROM clan_members WHERE clan_id=c.id)<${x?'c.capacity':'12'}
        AND NOT EXISTS(SELECT 1 FROM clan_members m WHERE ${memberMatch})
        AND NOT EXISTS(SELECT 1 FROM clan_invites i WHERE i.clan_id=c.id AND ${canonical('i.to_account')}=? AND i.status='open')
        AND (SELECT COUNT(*) FROM clan_invites WHERE clan_id=c.id AND status='open')<50
        AND (SELECT COUNT(*) FROM clan_invites WHERE clan_id=c.id AND created_at>?)<?
        AND (SELECT COUNT(*) FROM attempts WHERE ${canonical('account_id')}=? AND kind='clans:invite-target' AND at>?)<?`).bind(id(),target,now,own.clan_id,own.account_id,target,target,now-CLAN_CHURN.windowMs,CLAN_CHURN.inviteMax,target,now-CLAN_CHURN.windowMs,CLAN_CHURN.inviteTargetMax),
        // This is immediately after the invite INSERT: duplicates/no-op invites debit no recipient allowance.
        db.prepare('INSERT INTO attempts(account_id,kind,at) SELECT ?,?,? WHERE changes()=1').bind(target,'clans:invite-target',now)
      ]);
      if (changes(r[1])) return json(200,{ok:true});
      const used=await db.prepare('SELECT COUNT(*) AS n FROM clan_invites WHERE clan_id=? AND created_at>?').bind(own.clan_id,now-CLAN_CHURN.windowMs).first();
      const inbound=await db.prepare(`SELECT COUNT(*) n FROM attempts WHERE ${canonical('account_id')}=? AND kind='clans:invite-target' AND at>?`).bind(target,now-CLAN_CHURN.windowMs).first();
      return soft(Number(used?.n)>=CLAN_CHURN.inviteMax||Number(inbound?.n)>=CLAN_CHURN.inviteTargetMax ? 'rate' : 'invite-unavailable');
    }
    if (route==='officer') {
      if (typeof b.on!=='boolean') return soft('officer');
      const r=await db.prepare(`UPDATE clan_members SET is_officer=? WHERE clan_id=? AND ${canonical('account_id')}=? AND account_id<>?
        AND EXISTS(SELECT 1 FROM clans WHERE id=? AND leader_account=? AND archived_at IS NULL)`).bind(b.on?1:0,own.clan_id,target,own.account_id,own.clan_id,own.account_id).run();
      return changes(r) ? json(200,{ok:true}) : soft('member-unavailable');
    }
    if (route==='kick') {
      const history=await clanDepartureStatements(db,{clanId:own.clan_id,account:target,actor:own.account_id,now,kick:true});
      const r=await db.batch([...history,db.prepare(`DELETE FROM clan_members WHERE clan_id=? AND ${canonical('account_id')}=?
        AND account_id<>? AND EXISTS(SELECT 1 FROM clans WHERE id=? AND leader_account=? AND archived_at IS NULL)`).bind(own.clan_id,target,own.account_id,own.clan_id,own.account_id)]);
      return changes(r[history.length]) ? json(200,{ok:true}) : soft('member-unavailable');
    }
    if (!Number.isSafeInteger(b.revision)) return soft('revision');
    const r=await db.prepare(`UPDATE clans SET leader_account=(SELECT m.account_id FROM clan_members m WHERE m.clan_id=clans.id AND ${memberMatch}),revision=revision+1
      WHERE id=? AND leader_account=? AND revision=? AND archived_at IS NULL
      AND EXISTS(SELECT 1 FROM clan_members m WHERE m.clan_id=clans.id AND ${memberMatch})`).bind(target,own.clan_id,own.account_id,b.revision,target).run();
    return changes(r) ? json(200,{ok:true}) : soft('stale');
  } catch(e) {
    const message=String(e && e.message);
    if (/clans:(full|member|closed)/.test(message)) return soft(message.match(/clans:(full|member|closed)/)[1]);
    if (/UNIQUE constraint failed: clans.name/i.test(message)) return soft('name-taken');
    if (isTagConflict({message})) return soft('tag-taken');
    if (/UNIQUE constraint failed: clan_members.account_id/i.test(message)) return soft('member');
    if (/UNIQUE constraint failed: clan_requests/i.test(message)) return soft('request-exists');
    if (/clanexp:assert/.test(message)) return soft('stale');
    if (/clans:capacity-shrink/.test(message)) return soft('stale');
    return dbError(e);
  }
}

// Public directory of clans that accept direct entry or applications. No member identities.
async function directory(db, x) {
  if (!x) return json(200,{ok:true,clans:[]});
  const rows=(await db.prepare(`SELECT c.id,c.name,c.icon,c.join_mode,c.capacity,(SELECT COUNT(*) FROM clan_members WHERE clan_id=c.id) AS members
    FROM clans c WHERE c.archived_at IS NULL AND c.join_mode IN ('open','request') ORDER BY c.created_at DESC,c.id LIMIT 50`).all()).results||[];
  return json(200,{ok:true,clans:rows.map(r=>({id:r.id,name:r.name,icon:r.icon,joinMode:r.join_mode,members:r.members,capacity:r.capacity,full:r.members>=r.capacity}))});
}
