import { megaProviderLinkStatements } from './c8-mega-link.js';
import { clanProviderLinkStatements } from './pt-clans-account.js';
import { seal, unseal, readCookie, sessionAccount, sessionCookie } from './pt-cloud.js';
import { moveStatements, ACCOUNT_COLUMNS } from './pt-telegram.js';
import { passwordAlias } from './w3-11-password-session.js';
import { walletRow } from './mega-region-wallet.js';

const TTL=600000;
const cookieName=cfg=>cfg.secure?'__Host-pt_password_provider':'pt_password_provider';
const cookie=(cfg,value)=>`${cookieName(cfg)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${cfg.secure?'; Secure':''}`;
const json=(status,body,c=null)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...(c?{'Set-Cookie':c}:{})}});
const credentials=(db,account)=>db.prepare('SELECT * FROM password_credentials WHERE account_id=?').bind(account).first();
const saveRow=(db,account)=>db.prepare('SELECT save,rev FROM saves WHERE account_id=?').bind(account).first();

export async function passwordLinkIntent(request,cfg,now){
  if(new URL(request.url).searchParams.get('link')!=='password')return null;
  if(!cfg.passwordEnabled)return false;
  const account=await sessionAccount(cfg,request.headers.get('Cookie'),now),row=account?await credentials(cfg.db,account):null;
  return row?{a:account,v:row.auth_epoch}:false;
}

// OAuth authenticated the target; preserve the source cookie until the explicit full-account choice commits.
export async function passwordProviderCookie(cfg,intent,target,now){
  const row=await credentials(cfg.db,intent.a);
  if(!row||row.auth_epoch!==intent.v)throw Error('PASSWORD_LINK_CHANGED');
  target=await passwordAlias(cfg.db,target);
  if(!target)throw Error('PASSWORD_LINK_CHANGED');
  const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  return cookie(cfg,await seal(cfg.sessionSecret,'password-provider',{source:intent.a,target,epoch:intent.v,token:nonce,e:now+TTL}));
}

function summary(row){
  let save;try{save=JSON.parse(row?.save||'null');}catch{save=null;}
  return {hasProgress:!!(save&&(save.partner||save.stats?.runs||Object.keys(save.owned||{}).length)),revision:row?.rev||0};
}

async function fullProgressMoves(db,from,to,now){
  // Auth ownership is updated explicitly in this same batch, independent of which progress line wins.
  // Keep every existing gameplay/history column from the original atomic planner.
  const planner={prepare(sql){
    if(/^UPDATE (?:OR IGNORE )?password_(credentials|transfers)\b/.test(sql))return {bind:()=>null};
    return db.prepare(sql);
  }};
  return (await moveStatements(planner,from,to,now)).slice(0,-1).filter(Boolean);
}

async function canonicalIdentityFence(db,accounts){
  const hasLinks=!!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='account_links'").first();
  const predicates=[],values=[];
  // Fence table absence as well: creating the optional link table must not bypass this snapshot.
  if(!hasLinks)predicates.push("NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_links')");
  for(const account of accounts){
    if(await walletRow(db,account))return null;
    const alias=await db.prepare('SELECT target FROM password_aliases WHERE source=?').bind(account).first();
    predicates.push("COALESCE((SELECT target FROM password_aliases WHERE source=?),'')=?");values.push(account,alias?.target||'');
    if(hasLinks&&account.startsWith('google_')){
      const link=await db.prepare('SELECT tg_id FROM account_links WHERE google_id=?').bind(account).first();
      predicates.push("COALESCE((SELECT tg_id FROM account_links WHERE google_id=?),'')=?");values.push(account,link?.tg_id||'');
    }
    if(await passwordAlias(db,account)!==account)return null;
  }
  return {sql:predicates.join(' AND '),values};
}

export async function handlePasswordProvider(request,cfg,body,now){
  const intent=await unseal(cfg.sessionSecret,'password-provider',readCookie(request.headers.get('Cookie'),cookieName(cfg)),now);
  if(!intent)return json(401,{error:'invalid-credentials'});
  const db=cfg.db;
  const receipt=await db.prepare('SELECT * FROM password_provider_receipts WHERE token=?').bind(intent.token).first();
  if(receipt){
    if(receipt.source!==intent.source||receipt.target!==intent.target||receipt.auth_epoch!==intent.epoch+1)return json(401,{error:'invalid-credentials'});
    const canonical=await passwordAlias(db,receipt.target);
    if(!canonical)return json(401,{error:'invalid-credentials'});
    const row=await credentials(db,canonical);
    if(!row||row.auth_epoch!==receipt.auth_epoch)return json(401,{error:'invalid-credentials'});
    return json(200,{ok:true,linked:true},await sessionCookie(cfg,canonical,now+1,row.auth_epoch));
  }
  const account=await sessionAccount(cfg,request.headers.get('Cookie'),now),row=await credentials(db,intent.source);
  if(account!==intent.source||!row||row.auth_epoch!==intent.epoch)return json(401,{error:'invalid-credentials'});
  if(intent.target===intent.source)return json(200,{ok:true,linked:true});
  const targetCredential=await credentials(db,intent.target);
  if(targetCredential)return json(409,{error:'conflict'});
  const source=await saveRow(db,intent.source),target=await saveRow(db,intent.target);
  const revisionToken=await seal(cfg.sessionSecret,'password-provider-revisions',{token:intent.token,source:source?.rev||0,target:target?.rev||0,e:now+TTL});
  if(request.method==='GET')return json(200,{ok:true,password:summary(source),provider:summary(target),revisionToken});
  const version=await unseal(cfg.sessionSecret,'password-provider-revisions',body.revisionToken,now);
  if(!version||version.token!==intent.token||version.source!==(source?.rev||0)||version.target!==(target?.rev||0))return json(409,{error:'conflict'});
  if(body.choice!=='password'&&body.choice!=='provider')return json(400,{error:'bad-input'});
  const identity=await canonicalIdentityFence(db,[intent.source,intent.target]);
  if(!identity)return json(409,{error:'conflict'});
  const from=body.choice==='password'?intent.target:intent.source;
  const archive='arch_pwd_'+intent.token;
  let mega;try{mega=await megaProviderLinkStatements(db,{source:intent.source,target:intent.target,choice:body.choice,archive,now,proof:{kind:'password',id:intent.token}});}catch{return json(503,{error:'unavailable'});}
  let clans;try{clans=await clanProviderLinkStatements(db,{source:intent.source,target:intent.target});}catch{return json(503,{error:'unavailable'});}
  if(clans.error)return clans.error;
  // Reuse the existing full ACCOUNT_COLUMNS atomic transfer planner, discarding only its Google→TG link INSERT.
  const archiveMoves=await fullProgressMoves(db,from,archive,now);
  const chosenMoves=body.choice==='password'?await fullProgressMoves(db,intent.source,intent.target,now):[];
  const nextEpoch=row.auth_epoch+1,guard='provider_'+intent.token;
  const list=[
    db.prepare(`INSERT INTO password_assertions(token,valid) VALUES(?,CASE WHEN EXISTS(SELECT 1 FROM password_credentials WHERE account_id=? AND auth_epoch=?) AND COALESCE((SELECT rev FROM saves WHERE account_id=?),0)=? AND COALESCE((SELECT rev FROM saves WHERE account_id=?),0)=? AND NOT EXISTS(SELECT 1 FROM password_credentials WHERE account_id=?) AND (${identity.sql}) THEN 1 ELSE 0 END)`).bind(guard,intent.source,row.auth_epoch,intent.source,version.source,intent.target,version.target,intent.target,...identity.values),
    db.prepare('INSERT INTO password_provider_receipts(token,source,target,auth_epoch,committed_at) VALUES(?,?,?,?,?)').bind(intent.token,intent.source,intent.target,nextEpoch,now),
    ...clans.before,...mega.before,...archiveMoves,...chosenMoves,
    db.prepare('UPDATE saves SET rev=? WHERE account_id=?').bind(Math.max(version.source,version.target)+1,intent.target),
    db.prepare('UPDATE password_credentials SET account_id=?,auth_epoch=? WHERE account_id=?').bind(intent.target,nextEpoch,intent.source),
    db.prepare('UPDATE password_transfers SET account_id=? WHERE account_id=?').bind(intent.target,intent.source),
    db.prepare('INSERT INTO password_aliases(source,target,archived_created,linked_at) VALUES(?,?,NULL,?) ON CONFLICT(source) DO UPDATE SET target=excluded.target,linked_at=excluded.linked_at').bind(intent.source,intent.target,now),
    db.prepare('INSERT INTO password_aliases(source,target,archived_created,linked_at) VALUES(?,?,NULL,?) ON CONFLICT(source) DO UPDATE SET target=excluded.target,linked_at=excluded.linked_at').bind(intent.target,intent.target,now),
    db.prepare('DELETE FROM password_assertions WHERE token=?').bind(guard),
    ...clans.after,...mega.after
  ];
  try{await db.batch(list);}catch{
    const committed=await db.prepare('SELECT target FROM password_provider_receipts WHERE token=?').bind(intent.token).first();
    if(committed)return handlePasswordProvider(request,cfg,body,now);
    return json(409,{error:'conflict'});
  }
  return json(200,{ok:true,linked:true},await sessionCookie(cfg,intent.target,now+1,nextEpoch));
}

// Export the reused inventory only for source-contract assertions; no reduced save-only transfer inventory.
export const PASSWORD_ACCOUNT_COLUMNS=ACCOUNT_COLUMNS;
