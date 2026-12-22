// Weekly scores derive from accepted server runs and immutable roster history.
// No grants, save writes, timers or client run-end authority.
import { seasonsActive, clanSeasonValue } from './seasons-sql.js';
import { socialEnabled, socialAllowed } from './social-access.js';
import { linkedAccount } from './pt-cloud.js';
import { passwordAlias } from './w3-11-password-session.js';
import { CLAN_POINTS, effectiveWeights } from './pt-clans-rules.js';
export const CLAN_WEEK_TIMEZONE='Europe/Madrid';
const enabled=env=>socialEnabled(env,'CLANS');
const canonical=column=>`COALESCE((SELECT tg_id FROM account_links WHERE google_id=${column}),${column})`;
const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:CLAN_WEEK_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const timeFormat=new Intl.DateTimeFormat('en-CA',{timeZone:CLAN_WEEK_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const parts=(format,time)=>Object.fromEntries(format.formatToParts(new Date(time)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
const dateISO=date=>date.toISOString().slice(0,10);
const addDays=(day,n)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return dateISO(d);};
function midnight(day){
  const target=Date.parse(day+'T00:00:00Z');let guess=target;
  for(let n=0;n<3;n++){const p=parts(timeFormat,guess);const local=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);guess+=target-local;}
  return guess;
}
export function clanCalendar(time){
  if(!Number.isSafeInteger(time)||time<0)throw new TypeError('clans:time');
  const p=parts(dateFormat,time),day=p.year+'-'+p.month+'-'+p.day;
  const weekday=new Date(day+'T00:00:00Z').getUTCDay()||7;const week=addDays(day,1-weekday);
  return {day,week,startsAt:midnight(week),endsAt:midnight(addDays(week,7)),nextWeek:addDays(week,7)};
}
async function weeklyInstalled(db){return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='clan_week_meta'").first();}
// The receipt INSERT writes clan_run_outbox, so its SHAPE is probed, not only its name (team 17.11 risk b): a C0-shaped
// INSERT against the 0020 table (or the reverse) would abort the whole accepted-run batch. 'c0' = migration 0032 applied
// (exactly the kind/run_ref/account_id/accepted_at/rules_version columns AND clan_run_points + clan_points_total);
// 'legacy' = exactly the 0020 shape; null = absent or any other shape, which writes no outbox statement at all (fail
// closed for clans only: the run itself is still stored).
export async function clanOutboxShape(db){
  const cols=new Set(((await db.prepare('PRAGMA table_info(clan_run_outbox)').all()).results||[]).map(c=>c.name));
  if(!cols.size)return null;
  if(cols.size===5&&['kind','run_ref','account_id','accepted_at','rules_version'].every(c=>cols.has(c))){
    const n=await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('clan_run_points','clan_points_total','clan_run_settled')").first();
    return Number(n?.n)===3?'c0':null;
  }
  return cols.size===4&&['run_id','account_id','accepted_at','kind'].every(c=>cols.has(c))?'legacy':null;
}
export async function clanDepartureStatements(db,{clanId,account,actor,now,kick=false}){
  if(!await weeklyInstalled(db))return [];
  const guard=kick?'c.leader_account=? AND m.account_id<>?':'(c.leader_account<>? OR (SELECT COUNT(*) FROM clan_members WHERE clan_id=c.id)=1)';
  const binds=kick?[now,clanId,account,actor,actor]:[now,clanId,account,actor];
  return [db.prepare(`UPDATE clan_member_spans SET left_at=? WHERE clan_id=? AND left_at IS NULL AND EXISTS(
    SELECT 1 FROM clan_members m JOIN clans c ON c.id=m.clan_id WHERE m.clan_id=clan_member_spans.clan_id
      AND ${canonical('m.account_id')}=? AND ${canonical('m.account_id')}=${canonical('clan_member_spans.account_id')}
      AND c.archived_at IS NULL AND ${guard})`).bind(...binds)];
}
async function freeze(db,time){
  const cal=clanCalendar(time);const meta=await db.prepare('SELECT installed_at FROM clan_week_meta WHERE id=1').first();
  if(!meta)throw new Error('clans:weekly-schema');
  // Start with the first complete week after installation: old departures cannot be invented.
  if(cal.startsAt<=meta.installed_at)return {...cal,pending:true};
  if(await db.prepare('SELECT 1 FROM clan_week_seals WHERE week=?').bind(cal.week).first())return {...cal,pending:false};
  const nonce=crypto.randomUUID();
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO clan_week_seals(week,starts_at,ends_at,nonce) VALUES(?,?,?,?)').bind(cal.week,cal.startsAt,cal.endsAt,nonce),
    db.prepare(`INSERT INTO clan_week_roster(week,clan_id,span_id,account_id)
      SELECT ?,s.clan_id,s.id,s.account_id FROM clan_member_spans s JOIN clans c ON c.id=s.clan_id
      WHERE s.joined_at<? AND (s.left_at IS NULL OR s.left_at>?) AND c.created_at<? AND (c.archived_at IS NULL OR c.archived_at>?)
      AND EXISTS(SELECT 1 FROM clan_week_seals WHERE week=? AND nonce=?)`).bind(cal.week,cal.startsAt,cal.startsAt,cal.startsAt,cal.startsAt,cal.week,nonce)
  ]);
  return {...cal,pending:false};
}
// Points config: the shipped CLAN_POINTS. The setter exists only so real-handler tests can exercise an approved formula;
// production code never calls it.
let pointsConfig=null; // null = CLAN_POINTS (read lazily: pt-clans-rules is part of an import cycle via pt-game)
export function __setClanPointsConfigForTest(cfg){pointsConfig=cfg||null;}
// Native identity chain (Review A C0 A2): the outbox keeps the RAW producer account forever; its canonical owner is resolved at
// drain time through the resolver the password provider uses (passwordAlias follows password_aliases and account_links),
// falling back to the Telegram link alone when the password tables do not exist.
async function hasTable(db,name){return !!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").bind(name).first();}
export async function clanReceiptOwner(db,raw){
  if(await hasTable(db,'password_aliases')){const a=await passwordAlias(db,raw);if(a)return a;}
  return linkedAccount(db,raw);
}
// Snapshot the raw identity's forward edges before resolving it. Recheck inside the write batch:
// linking may move membership after resolution, but must never finalize that stale owner as ineligible.
async function receiptFence(db,raw,owner){
  const pw=await hasTable(db,'password_aliases'),links=await hasTable(db,'account_links');
  const edges=[links?"SELECT 'tg' kind,google_id source,tg_id target FROM account_links":null,
    pw?"SELECT 'password' kind,source,target FROM password_aliases":null].filter(Boolean);
  if(!edges.length)return [];
  const snapshot=`WITH RECURSIVE e(kind,source,target) AS (${edges.join(' UNION ALL ')}),
    c(a) AS (SELECT ? UNION SELECT e.target FROM e JOIN c ON e.source=c.a)
    SELECT json_group_array(json_array(kind,source,target)) AS value FROM
      (SELECT kind,source,target FROM e WHERE source IN (SELECT a FROM c) ORDER BY kind,source,target)`;
  const value=await db.prepare(snapshot).bind(raw).first();
  const before=value.value;
  if(await clanReceiptOwner(db,raw)!==owner)return null;
  return [db.prepare(`SELECT CASE WHEN (${snapshot})=? THEN 1 ELSE json_extract('{}','clans:receipt-owner-changed') END`).bind(raw,before)];
}
async function receiptBatch(db,fence,list){
  if(fence===null)return [];
  try{return (await db.batch([...fence,...list])).slice(fence.length);}
  catch(error){
    // Only this explicit ownership race is retryable; leave the raw receipt intact for its new owner.
    if(String(error?.message).includes('clans:receipt-owner-changed'))return [];
    throw error;
  }
}
// Raw identities that may resolve to this canonical account: reverse edges of account_links and password_aliases (bounded).
// Every row found is still checked with clanReceiptOwner before it is drained for this account.
async function rawCohort(db,account){
  const pw=await hasTable(db,'password_aliases'),links=await hasTable(db,'account_links');
  const edges=[links?'SELECT google_id AS source,tg_id AS target FROM account_links':null,pw?'SELECT source,target FROM password_aliases':null].filter(Boolean);
  if(!edges.length)return [account];
  const rows=(await db.prepare(`WITH RECURSIVE e(source,target) AS (${edges.join(' UNION ALL ')}),
    c(a,d) AS (SELECT ?,0 UNION SELECT e.source,c.d+1 FROM e JOIN c ON e.target=c.a WHERE c.d<16)
    SELECT DISTINCT a FROM c LIMIT 64`).bind(account).all()).results||[];
  return rows.map(r=>r.a);
}
// Settlement + guarded delete for one raw receipt key, appended after its point statement in the same batch.
function settleStatements(db,{kind,runRef,raw,owner,now}){
  return [db.prepare(`INSERT OR IGNORE INTO clan_run_settled(kind,run_ref,account_id,owner,outcome,settled_at)
      SELECT ?,?,?,?,CASE WHEN EXISTS(SELECT 1 FROM clan_run_points WHERE kind=? AND run_ref=? AND account_id=?) THEN 'points' ELSE 'none' END,?`)
      .bind(kind,runRef,raw,owner,kind,runRef,owner,now),
    db.prepare('DELETE FROM clan_run_outbox WHERE kind=? AND run_ref=? AND account_id=? AND EXISTS(SELECT 1 FROM clan_run_settled WHERE kind=? AND run_ref=? AND account_id=?)')
      .bind(kind,runRef,raw,kind,runRef,raw)];
}
const COOP_REF=/^[A-Za-z0-9_.:-]{1,128}$/;
// Append AFTER the run INSERT in its original atomic batch, only from a trusted server route. kind is route context, never
// request data. Producers pass the RAW account they hold (solo: the session account, pt-game.js; co-op: the roster uid);
// the drain canonicalizes it. Gate, per account, both kinds: CLANS flag on, the account allowed by the CLANS allowlist
// (social-access.js), outbox shape known. 'ordinary-solo': nonce is the server's private insert nonce when rid is used.
// 'coop' (C0 only): coopRunId = coop_runs.run_id of the run inserted EARLIER in the same batch; the row is written only if
// that run is stored with status 'ranked'; rulesVersion = its rules_version. Exactly-once: INSERT OR IGNORE on
// (kind, run_ref, account_id).
export async function clanRunReceiptStatements(env,{canonicalAccountId:account,acceptedAt},{kind,nonce=null,coopRunId=null,rulesVersion=null}={}){
  if(!enabled(env)||(kind!=='ordinary-solo'&&kind!=='coop'))return [];
  if(!await socialAllowed(env,'CLANS',account))return [];
  const shape=await clanOutboxShape(env.DB);
  if(!shape||(kind==='coop'&&shape!=='c0'))return [];
  if(typeof account!=='string'||!account||!Number.isSafeInteger(acceptedAt))throw new TypeError('clans:receipt');
  if(kind==='coop'){
    if(typeof coopRunId!=='string'||!COOP_REF.test(coopRunId)||(rulesVersion!==null&&typeof rulesVersion!=='string'))throw new TypeError('clans:receipt');
    const ranked=await coopRanked(env.DB);
    if(!ranked)return [];
    return [env.DB.prepare(`INSERT OR IGNORE INTO clan_run_outbox(kind,run_ref,account_id,accepted_at,rules_version)
      SELECT 'coop',c.run_id,?,?,? FROM coop_runs c WHERE c.run_id=? AND ${ranked}`).bind(account,acceptedAt,rulesVersion,coopRunId)];
  }
  if(nonce!==null&&typeof nonce!=='string')throw new TypeError('clans:receipt');
  const where=`FROM runs WHERE id=(SELECT MAX(id) FROM runs) AND account_id=? AND created_at=? AND flags='' AND (? IS NULL OR json_extract(build,'$.nonce')=?)`;
  return [env.DB.prepare(shape==='c0'
    ?`INSERT OR IGNORE INTO clan_run_outbox(kind,run_ref,account_id,accepted_at,rules_version) SELECT 'ordinary-solo',CAST(id AS TEXT),account_id,created_at,NULL ${where}`
    :`INSERT OR IGNORE INTO clan_run_outbox(run_id,account_id,accepted_at,kind) SELECT id,account_id,created_at,'ordinary-solo' ${where}`).bind(account,acceptedAt,nonce,nonce)];
}
// null = no coop_runs table; otherwise the SQL predicate for a ranked co-op run (0031 status, or every 0023 row before 0031).
async function coopRanked(db){
  const cols=new Set(((await db.prepare('PRAGMA table_info(coop_runs)').all()).results||[]).map(c=>c.name));
  if(!cols.has('run_id'))return null;
  return cols.has('status')?"c.status='ranked'":'1=1';
}
// Per-run points (spec Â§0.1/Â§0.3, Â§11.2): server-held facts only; weights from CLAN_POINTS (all 0 while not approved);
// capped per run. The row goes to the clan whose membership span contains accepted_at (all-time, no freeze); a member with
// no clan, a banned player, a flagged solo run or an unranked co-op run writes no row. account = canonical account.
// T041: with seasons active the row's season is resolved in the statement from its own server time (NULL otherwise).
function pointsStatement(db,{kind,runRef,raw,account,acceptedAt,ranked='1=1',season=false}){
  const seasonSql=season?clanSeasonValue(kind):'NULL';
  const cfg=pointsConfig||CLAN_POINTS,w=effectiveWeights(cfg),cap=cfg.proposal.cap,mult=cfg.proposal.difficulty;
  const span=`JOIN clan_member_spans s ON ${canonical('s.account_id')}=? AND s.joined_at<=? AND (s.left_at IS NULL OR s.left_at>?)
    JOIN players p ON p.account_id=? AND p.banned=0`;
  const unsettled=`NOT EXISTS(SELECT 1 FROM clan_run_settled WHERE kind=? AND run_ref=? AND account_id=?)`;
  const head='INSERT OR IGNORE INTO clan_run_points(kind,run_ref,account_id,clan_id,span_id,points,formula_version,accepted_at,season)';
  // Security pre-audit CLAN-01 (17.11): a replayed native run (same client run id, build.rid, re-accepted later as a new runs row)
  // earns no second clan credit in the same clan and clan week. The guard is part of this one INSERT...SELECT, which D1 executes
  // serially, so the credit per (clan, clan week, account, rid) is exactly-once; a run without rid is never deduplicated.
  if(kind==='ordinary-solo'){const week=clanCalendar(acceptedAt);
    return db.prepare(`${head} SELECT 'ordinary-solo',?,?,s.clan_id,s.id,MIN(?,CAST(r.kills*?*? AS INTEGER)),?,?,${seasonSql}
    FROM runs r ${span} WHERE r.id=? AND r.created_at=? AND r.flags='' AND r.kills>=0
      AND (json_extract(r.build,'$.rid') IS NULL OR NOT EXISTS(SELECT 1 FROM clan_run_points q JOIN runs r2 ON r2.id=CAST(q.run_ref AS INTEGER)
        WHERE q.kind='ordinary-solo' AND q.clan_id=s.clan_id AND q.account_id=? AND q.accepted_at>=? AND q.accepted_at<?
          AND json_extract(r2.build,'$.rid')=json_extract(r.build,'$.rid')))
      AND ${unsettled} ORDER BY s.id LIMIT 1`)
    .bind(runRef,account,cap,w.knockout,mult,cfg.version,acceptedAt,account,acceptedAt,acceptedAt,account,Number(runRef),acceptedAt,account,week.startsAt,week.endsAt,kind,runRef,raw||account);}
  return db.prepare(`${head} SELECT 'coop',?,?,s.clan_id,s.id,MIN(?,CAST(m.kos*?*? AS INTEGER)),?,?,${seasonSql}
    FROM coop_runs c JOIN coop_run_members m ON m.run_id=c.run_id AND m.uid=? ${span}
    WHERE c.run_id=? AND m.kos>=0 AND ${ranked} AND ${unsettled} ORDER BY s.id LIMIT 1`)
    .bind(runRef,account,cap,w.knockout,mult,cfg.version,acceptedAt,raw,account,acceptedAt,acceptedAt,account,runRef,kind,runRef,raw);
}
// Weekly day score (solo only, frozen roster, unchanged rule). Returns the statement list or pending before installation.
async function weeklyStatements(db,{runId,account,acceptedAt,queued}){
  const cal=await freeze(db,acceptedAt);if(cal.pending)return {statements:[],pending:true};
  return {pending:false,week:cal.week,statements:[db.prepare(`INSERT OR IGNORE INTO clan_week_runs(run_id,account_id,accepted_at,week,day,clan_id,span_id,kind)
    SELECT r.id,?,?,?, ?,w.clan_id,w.span_id,'ordinary-solo' FROM runs r JOIN clan_week_roster w ON w.week=?
    JOIN clan_member_spans s ON s.id=w.span_id JOIN players p ON p.account_id=?
    WHERE r.id=? AND r.created_at=? AND ((r.flags='' AND p.banned=0) OR ?=1) AND ${canonical('w.account_id')}=?
      AND s.joined_at<=? AND (s.left_at IS NULL OR s.left_at>?)
    ORDER BY w.span_id LIMIT 1`).bind(account,acceptedAt,cal.week,cal.day,cal.week,account,runId,acceptedAt,queued?1:0,account,acceptedAt,acceptedAt)]};
}
// Receipt fields are canonicalAccountId, runId, acceptedAt. kind is REQUIRED trusted
// server route context, never copied from a request body or inferred from client stats.
// With C0 the weekly row, the point row (+ its total, by trigger) and the outbox delete are ONE batch.
export async function recordClanAcceptedRun(env,receipt,{kind}={}){
  if(!enabled(env))return {ok:false,disabled:true};
  if(kind!=='ordinary-solo')return {ok:false,excluded:true};
  const {canonicalAccountId:account,runId,acceptedAt}=receipt||{};
  if(typeof account!=='string'||!Number.isSafeInteger(runId)||runId<1||!Number.isSafeInteger(acceptedAt))return {ok:false,error:'receipt'};
  if(!await socialAllowed(env,'CLANS',account))return {ok:false,disabled:true};
  const db=env.DB,shape=await clanOutboxShape(db),ref=String(runId);
  const original=await db.prepare('SELECT * FROM runs WHERE id=?').bind(runId).first();
  if(!original||original.created_at!==acceptedAt)return {ok:false,error:'receipt'};
  const stored=await db.prepare('SELECT account_id FROM clan_week_runs WHERE run_id=?').bind(runId).first();
  const queued=shape==='c0'
    ?await db.prepare("SELECT account_id FROM clan_run_outbox WHERE kind='ordinary-solo' AND run_ref=? AND accepted_at=?").bind(ref,acceptedAt).first()
    :shape==='legacy'?await db.prepare("SELECT account_id FROM clan_run_outbox WHERE run_id=? AND accepted_at=? AND kind='ordinary-solo'").bind(runId,acceptedAt).first():null;
  if((await (shape==='c0'?clanReceiptOwner:linkedAccount)(db,stored?.account_id||queued?.account_id||original.account_id))!==account)return {ok:false,error:'receipt'};
  const raw=queued?.account_id||original.account_id;
  const fence=shape==='c0'?await receiptFence(db,raw,account):[];
  const done=shape==='c0'?(queued?settleStatements(db,{kind:'ordinary-solo',runRef:ref,raw:queued.account_id,owner:account,now:Date.now()}):[])
    :shape==='legacy'?[db.prepare('DELETE FROM clan_run_outbox WHERE run_id=?').bind(runId)]:[];
  const points=shape==='c0'?[pointsStatement(db,{kind:'ordinary-solo',runRef:ref,raw,account,acceptedAt,season:await seasonsActive(env,db)})]:[];
  const weekly=await weeklyStatements(db,{runId,account,acceptedAt,queued});
  const list=[...weekly.statements,...points,...done];
  const r=list.length?await receiptBatch(db,fence,list):[];
  if(weekly.pending)return {ok:true,pending:true};
  return {ok:true,recorded:!!r[0]?.meta?.changes,week:weekly.week};
}
// Co-op consumer (C0): one outbox row -> at most one clan_run_points row (+ total), and the outbox row is deleted, in one batch.
async function recordCoopReceipt(env,row,account){
  const db=env.DB,fence=await receiptFence(db,row.account_id,account),ranked=await coopRanked(db);
  const settle=settleStatements(db,{kind:'coop',runRef:row.run_ref,raw:row.account_id,owner:account,now:Date.now()});
  if(!ranked)return receiptBatch(db,fence,settle);
  return receiptBatch(db,fence,[pointsStatement(db,{kind:'coop',runRef:row.run_ref,raw:row.account_id,account,acceptedAt:row.accepted_at,ranked,season:await seasonsActive(env,db)}),...settle]);
}
export async function drainClanRunReceipts(env,{limit=5,account=null}={}){
  if(!enabled(env))return {ok:false,disabled:true};
  if(!await socialAllowed(env,'CLANS',account))return {ok:false,disabled:true};
  if(!Number.isSafeInteger(limit)||limit<1||limit>10)throw new TypeError('clans:receipt-limit');
  const shape=await clanOutboxShape(env.DB);
  if(!await weeklyInstalled(env.DB)||!shape)return {ok:false,disabled:true};
  if(shape==='legacy'){
    const rows=(await env.DB.prepare(`SELECT * FROM clan_run_outbox WHERE ${canonical('account_id')}=? ORDER BY run_id LIMIT ?`).bind(account,limit).all()).results||[];
    for(const row of rows)await recordClanAcceptedRun(env,{canonicalAccountId:await linkedAccount(env.DB,row.account_id),runId:row.run_id,acceptedAt:row.accepted_at},{kind:row.kind});
    const pending=await env.DB.prepare(`SELECT COUNT(*) AS n FROM clan_run_outbox WHERE ${canonical('account_id')}=?`).bind(account).first();
    return {ok:true,processed:rows.length,pending:Number(pending?.n)||0};
  }
  // C0: raw receipts of every identity that resolves to this account (provider-aware), each re-checked with the native chain.
  const cohort=JSON.stringify(await rawCohort(env.DB,account));
  const rows=(await env.DB.prepare('SELECT * FROM clan_run_outbox WHERE account_id IN (SELECT value FROM json_each(?)) ORDER BY accepted_at,kind,run_ref,account_id LIMIT ?').bind(cohort,limit).all()).results||[];
  let processed=0;
  for(const row of rows){
    if(await clanReceiptOwner(env.DB,row.account_id)!==account)continue;
    processed++;
    if(row.kind==='coop')await recordCoopReceipt(env,row,account);
    else await recordClanAcceptedRun(env,{canonicalAccountId:account,runId:Number(row.run_ref),acceptedAt:row.accepted_at},{kind:row.kind});
  }
  const pending=await env.DB.prepare('SELECT COUNT(*) AS n FROM clan_run_outbox WHERE account_id IN (SELECT value FROM json_each(?))').bind(cohort).first();
  return {ok:true,processed,pending:Number(pending?.n)||0};
}
const SCORE_SQL=`WITH eligible AS (
  SELECT l.*,ROW_NUMBER() OVER(PARTITION BY ${canonical('l.account_id')},l.day ORDER BY l.accepted_at,l.run_id) AS ord
  FROM clan_week_runs l JOIN runs r ON r.id=l.run_id JOIN players p ON p.account_id=${canonical('l.account_id')}
  WHERE l.week=? AND l.kind='ordinary-solo' AND r.created_at=l.accepted_at AND r.flags='' AND p.banned=0
), days AS (SELECT * FROM eligible WHERE ord=1), goals AS (
  SELECT clan_id,COUNT(*) AS roster_size,COUNT(*)*7 AS goal FROM clan_week_roster WHERE week=? GROUP BY clan_id
), scores AS (
  SELECT g.*,c.name,c.icon,(SELECT COUNT(*) FROM days d WHERE d.clan_id=g.clan_id) AS points
  FROM goals g JOIN clans c ON c.id=g.clan_id
)`;
const scoreRow=r=>({name:r.name,icon:r.icon,points:r.points,goal:r.goal,rosterSize:r.roster_size,percent:Math.floor(r.points*10000/r.goal)/100,complete:r.points>=r.goal});
export async function clanWeeklyView(env,{account,clanId=null,now=Date.now()}){
  if(!enabled(env))return {ok:false,disabled:true};
  if(!await socialAllowed(env,'CLANS',account))return {ok:false,disabled:true};
  const synced=await drainClanRunReceipts(env,{account});const db=env.DB,cal=await freeze(db,now);
  const base={ok:true,enabled:true,timezone:CLAN_WEEK_TIMEZONE,week:cal.week,startsAt:cal.startsAt,endsAt:cal.endsAt,nextStartsAt:cal.endsAt,pending:cal.pending,pendingReceipts:synced.pending,top:[],own:null,roster:[]};
  if(cal.pending)return base;
  const top=(await db.prepare(SCORE_SQL+' SELECT * FROM scores ORDER BY CAST(points AS REAL)/goal DESC,points DESC,clan_id ASC LIMIT 50').bind(cal.week,cal.week).all()).results||[];
  base.top=top.map((r,i)=>({...scoreRow(r),rank:i+1}));
  if(!clanId)return base;
  const own=await db.prepare(SCORE_SQL+` SELECT s.*,(SELECT COUNT(*)+1 FROM scores o WHERE o.points*s.goal>s.points*o.goal
    OR (o.points*s.goal=s.points*o.goal AND (o.points>s.points OR (o.points=s.points AND o.clan_id<s.clan_id)))) AS rank FROM scores s WHERE s.clan_id=?`).bind(cal.week,cal.week,clanId).first();
  if(!own)return base;
  base.own={...scoreRow(own),rank:own.rank};
  const roster=(await db.prepare(SCORE_SQL+` SELECT w.span_id,w.account_id,p.nick,(SELECT COUNT(*) FROM days d WHERE d.span_id=w.span_id AND d.clan_id=w.clan_id) AS points
    FROM clan_week_roster w LEFT JOIN players p ON p.account_id=${canonical('w.account_id')} WHERE w.week=? AND w.clan_id=? ORDER BY w.span_id`).bind(cal.week,cal.week,cal.week,clanId).all()).results||[];
  for(const member of roster)base.roster.push({nick:member.nick||null,points:member.points,mine:(await linkedAccount(db,member.account_id))===account});
  return base;
}
// Current flags and bans are read for every score query. Review never rewrites
// accepted runs, save data, grants or a cached counter; reversals are visible too.
export async function reviewClanRun(env,{runId}){
  if(!enabled(env))return {ok:false,disabled:true};
  if(!Number.isSafeInteger(runId)||runId<1)return {ok:false,error:'receipt'};
  const row=await env.DB.prepare('SELECT week,clan_id FROM clan_week_runs WHERE run_id=?').bind(runId).first();
  return {ok:true,affected:!!row,week:row?.week||null};
}
