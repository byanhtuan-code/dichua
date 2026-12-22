import { cloudConfig, sessionAccount, sessionCookie, MAX_SAVE_BYTES } from './pt-cloud.js';
import { registrationInput, loginKey, passwordProblem } from './w3-11-password-input.js';
import { passwordRecord, verifyPassword, newRecoveryCode, recoveryDigest, verifyRecoveryCode } from './w3-11-password-crypto.js';
import { handlePasswordProvider } from './w3-11-password-provider.js';

const enc = new TextEncoder();
const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,'0')).join('');
const identifier = x => typeof x === 'string' && /^[a-f0-9]{32}$/.test(x);
const object = x => !!x && typeof x === 'object' && !Array.isArray(x);
export const json = (status, body, cookie = null) => new Response(JSON.stringify(body), {status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(cookie ? {'Set-Cookie':cookie} : {})}});
const read = (db, login) => db.prepare('SELECT * FROM password_credentials WHERE login_key = ?').bind(login).first();
const accountRow = (db, account) => db.prepare('SELECT * FROM password_credentials WHERE account_id = ?').bind(account).first();
const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
const actions = new Set(['status','provider','register','login','reset','rotate','attach','ack']);
const loginTaken = error => /UNIQUE constraint failed:\s*password_credentials\.login_key\b/i.test(String(error?.message));

// ASSUMPTION: ten-minute windows; 10 attempts per login/action, 40 per IP/action; 300ms minimum failure delay.
async function rate(db, cfg, request, action, login, now) {
  const key=await crypto.subtle.importKey('raw',enc.encode(cfg.sessionSecret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bucket=async value=>Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('password-rate:'+action+':'+value))),b=>b.toString(16).padStart(2,'0')).join('');
  // Never trust client-supplied forwarding headers; CF-Connecting-IP is supplied by the edge.
  const keys=[await bucket('ip:'+(request.headers.get('CF-Connecting-IP')||'local')),await bucket('login:'+login)];
  const until=now+600000;
  const results=await db.batch([
    db.prepare('INSERT INTO password_rate(bucket,attempts,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END, expires_at=CASE WHEN expires_at<=? THEN ? ELSE expires_at END RETURNING attempts').bind(keys[0],until,now,now,until),
    // An exhausted IP cannot create unbounded buckets by varying nonexistent logins.
    db.prepare('INSERT INTO password_rate(bucket,attempts,expires_at) SELECT ?,1,? WHERE (SELECT attempts FROM password_rate WHERE bucket=?)<=40 ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN expires_at<=? THEN 1 ELSE attempts+1 END, expires_at=CASE WHEN expires_at<=? THEN ? ELSE expires_at END RETURNING attempts').bind(keys[1],until,keys[0],now,now,until),
    db.prepare('DELETE FROM password_rate WHERE expires_at < ?').bind(now)
  ]);
  return Number(results[0].results[0].attempts)<=40 && Number(results[1].results[0]?.attempts)<=10;
}

export function assertion(db, sql, values = []) {
  const token=id();
  return {before:db.prepare(`INSERT INTO password_assertions(token,valid) VALUES(?,CASE WHEN (${sql}) THEN 1 ELSE 0 END)`).bind(token,...values),after:db.prepare('DELETE FROM password_assertions WHERE token=?').bind(token)};
}

async function register(db,cfg,body,now) {
  const input=registrationInput(body);
  if(!input||!identifier(body.requestId))return json(400,{error:'bad-input'});
  const guest=body.guest;
  if(guest && (!object(guest)||!object(guest.save)||!identifier(guest.transferId)))return json(400,{error:'bad-input'});
  const bytes=guest?JSON.stringify(guest.save):null;
  if(bytes && enc.encode(bytes).length>MAX_SAVE_BYTES)return json(413,{error:'too-large'});
  const fingerprint=await digest(bytes||'null');
  const previous=await read(db,input.login);
  if(previous){
    if(previous.request_id!==body.requestId)return json(409,{error:'login-taken'});
    const transfer=guest?await db.prepare('SELECT * FROM password_transfers WHERE transfer_id=?').bind(guest.transferId).first():null;
    if(previous.request_id===body.requestId && await verifyPassword(input.password,previous) && (!guest || transfer?.account_id===previous.account_id && transfer?.fingerprint===fingerprint && transfer?.request_id===body.requestId)){
      return json(200,{ok:true,needsRecovery:!!previous.needs_recovery,...(guest?{transferAck:true}:{})},await sessionCookie(cfg,previous.account_id,now,previous.auth_epoch));
    }
    return json(401,{error:'invalid-credentials'});
  }
  const record=await passwordRecord(input.password),code=newRecoveryCode(),account='pwd_'+id();
  const list=[db.prepare('INSERT INTO password_credentials(login_key,account_id,scheme,iterations,salt,hash,recovery_hash,request_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(input.login,account,record.scheme,record.iterations,record.salt,record.hash,await recoveryDigest(input.login,code),body.requestId,now)];
  if(guest){
    list.push(db.prepare('INSERT INTO saves(account_id,save,rev,updated_at) VALUES(?,?,1,?)').bind(account,bytes,now));
    list.push(db.prepare('INSERT INTO password_transfers(transfer_id,request_id,account_id,fingerprint,committed_at) VALUES(?,?,?,?,?)').bind(guest.transferId,body.requestId,account,fingerprint,now));
  }
  try{await db.batch(list);}catch(error){
    // A parallel identical registration may have committed; retry classification never replays its secret.
    const raced=await read(db,input.login);
    if(raced?.request_id===body.requestId)return register(db,cfg,body,now);
    if(loginTaken(error))return json(409,{error:'login-taken'});
    if(/UNIQUE|constraint/i.test(String(error.message)))return json(401,{error:'invalid-credentials'});
    throw error;
  }
  return json(200,{ok:true,recoveryCode:code,recoveryGeneration:1,needsRecovery:true,...(guest?{transferAck:true}:{})},await sessionCookie(cfg,account,now,1));
}

async function rotate(db,cfg,body,account,now,reset=false){
  if(typeof body.password!=='string'||enc.encode(body.password).length>1024)return json(401,{error:'invalid-credentials'});
  const row=reset?await read(db,loginKey(body.login)||''):await accountRow(db,account);
  const valid=reset?await verifyRecoveryCode(row?.login_key||'',body.recoveryCode,row?.recovery_hash):await verifyPassword(body.password,row);
  if(!valid||!row)return json(401,{error:'invalid-credentials'});
  if(reset && (passwordProblem(body.password)||body.password!==body.confirmPassword))return json(400,{error:'bad-input'});
  const code=newRecoveryCode(),hash=await recoveryDigest(row.login_key,code),next=row.generation+1;
  const record=reset?await passwordRecord(body.password):row;
  const fence=assertion(db,'SELECT EXISTS(SELECT 1 FROM password_credentials WHERE login_key=? AND generation=? AND auth_epoch=?)',[row.login_key,row.generation,row.auth_epoch]);
  await db.batch([fence.before,db.prepare('UPDATE password_credentials SET scheme=?,iterations=?,salt=?,hash=?,recovery_hash=?,generation=?,auth_epoch=auth_epoch+1,needs_recovery=1 WHERE login_key=?').bind(record.scheme,record.iterations,record.salt,record.hash,hash,next,row.login_key),fence.after]);
  return json(200,{ok:true,recoveryCode:code,recoveryGeneration:next,needsRecovery:true},await sessionCookie(cfg,row.account_id,now,row.auth_epoch+1));
}

async function attach(db,cfg,body,account,now){
  const input=registrationInput(body);if(!input)return json(400,{error:'bad-input'});
  if(await accountRow(db,account))return json(409,{error:'conflict'});
  const record=await passwordRecord(input.password),code=newRecoveryCode();
  await db.batch([db.prepare('INSERT INTO password_credentials(login_key,account_id,scheme,iterations,salt,hash,recovery_hash,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(input.login,account,record.scheme,record.iterations,record.salt,record.hash,await recoveryDigest(input.login,code),now)]);
  return json(200,{ok:true,recoveryCode:code,recoveryGeneration:1,needsRecovery:true},await sessionCookie(cfg,account,now,1));
}

export async function handlePassword(request,env,action,{now=Date.now(),delay=wait,cfg=cloudConfig(env)}={}) {
  const started=Date.now();
  const finish=async response=>{if(response.status===401||response.status===429)await delay(Math.max(0,300-(Date.now()-started)));return response;};
  try{
    if(!cfg.passwordEnabled)return json(404,{error:'disabled'});
    if(!actions.has(action))return json(404,{error:'not-found'});
    if(new URL(request.url).origin!==cfg.origin)return json(403,{error:'origin'});
    if(action==='provider'&&request.method==='GET')return await handlePasswordProvider(request,cfg,null,now);
    if(action==='status' && request.method==='GET'){
      const account=await sessionAccount(cfg,request.headers.get('Cookie'),now),row=account?await accountRow(cfg.db,account):null;
      return json(200,{enabled:true,signedIn:!!account,hasPassword:!!row,needsRecovery:!!row?.needs_recovery,recoveryGeneration:row?.generation||0});
    }
    if(request.method!=='POST')return json(405,{error:'method'});
    if(request.headers.get('Origin')!==cfg.origin)return json(403,{error:'origin'});
    if(!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||''))return json(400,{error:'bad-input'});
    const text=await request.text();if(enc.encode(text).length>MAX_SAVE_BYTES+4096)return json(413,{error:'too-large'});
    let body;try{body=JSON.parse(text);}catch{return json(400,{error:'bad-input'});}
    if(!object(body))return json(400,{error:'bad-input'});
    const account=await sessionAccount(cfg,request.headers.get('Cookie'),now);
    const login=loginKey(body.login)||account||'invalid';
    if(!await rate(cfg.db,cfg,request,action,login,now))return finish(json(429,{error:'rate',retryAfter:600}));
    if(action==='provider')return await handlePasswordProvider(request,cfg,body,now);
    if(action==='register'){
      if(account){
        const previous=await read(cfg.db,loginKey(body.login)||'');
        if(previous?.account_id!==account||previous?.request_id!==body.requestId)return json(409,{error:'progress-choice'});
      }
      return finish(await register(cfg.db,cfg,body,now));
    }
    if(action==='login'){
      const row=await read(cfg.db,loginKey(body.login)||'');
      if(typeof body.password!=='string'||enc.encode(body.password).length>1024)return finish(json(401,{error:'invalid-credentials'}));
      if(!await verifyPassword(body.password,row))return finish(json(401,{error:'invalid-credentials'}));
      return json(200,{ok:true,needsRecovery:!!row.needs_recovery,recoveryGeneration:row.generation},await sessionCookie(cfg,row.account_id,now,row.auth_epoch));
    }
    if(action==='reset')return finish(await rotate(cfg.db,cfg,body,null,now,true));
    if(!account)return finish(json(401,{error:'invalid-credentials'}));
    if(action==='rotate')return finish(await rotate(cfg.db,cfg,body,account,now));
    if(action==='attach')return await attach(cfg.db,cfg,body,account,now);
    if(action==='ack'){
      if(!Number.isSafeInteger(body.recoveryGeneration))return json(400,{error:'bad-input'});
      const result=await cfg.db.prepare('UPDATE password_credentials SET needs_recovery=0 WHERE account_id=? AND generation=?').bind(account,body.recoveryGeneration).run();
      return Number(result.meta?.changes)===1?json(200,{ok:true}):json(409,{error:'conflict'});
    }
    return json(404,{error:'not-found'});
  }catch(error){return loginTaken(error)?json(409,{error:'login-taken'}):json(503,{error:'unavailable'});}
}
