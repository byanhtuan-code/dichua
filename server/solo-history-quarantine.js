// Review-only transport storage. No projection, claim, wallet or approval code belongs here.
// The existing run parser admits 32 Ki UTF-16 code units, including non-ASCII legacy payloads.
export const SOLO_HISTORY_MAX_CHARS = 32 * 1024;
export const SOLO_HISTORY_MAX_BYTES = 128 * 1024;
export const SOLO_HISTORY_QUARANTINE_SCHEMA = `CREATE TABLE IF NOT EXISTS solo_history_quarantine (
  delivery_id TEXT PRIMARY KEY, quarantine_id TEXT NOT NULL, account_id TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL, legacy_rid TEXT, raw_body TEXT NOT NULL,
  received_at INTEGER NOT NULL, review_state TEXT NOT NULL DEFAULT 'pending' CHECK(review_state='pending')
)`;
export const SOLO_HISTORY_QUARANTINE_INDEX = `CREATE INDEX IF NOT EXISTS solo_history_quarantine_account
  ON solo_history_quarantine(account_id,quarantine_id,received_at,delivery_id)`;
const hash = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(n=>n.toString(16).padStart(2,'0')).join('');
function canonical(value,depth=0) {
  if(depth>64)throw Error('Invalid quarantine depth');
  if(value===null || ['string','boolean'].includes(typeof value))return JSON.stringify(value);
  if(typeof value==='number') {if(!Number.isFinite(value))throw Error('Invalid quarantine number');return JSON.stringify(value);}
  if(Array.isArray(value))return '['+value.map(v=>canonical(v,depth+1)).join(',')+']';
  return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key],depth+1)).join(',')+'}';
}
export async function retainSoloHistory(db,account,body,raw,now) {
  // Canonical grouping ignores key order, not fields/rid. Every delivery is retained, even when grouped.
  let normalized,rawDigest=false;
  try {normalized=canonical(body);}catch {normalized=raw;rawDigest=true;}
  // Canonicalization is bounded work, not a new terminal validation rule for legacy unknown fields.
  // Raw fallback has its own digest namespace; it never executes or recursively traverses the retained data.
  const digest=await hash(normalized),payloadHash=rawDigest?'raw-sha256/1:'+digest:digest;
  const quarantineId=await hash(JSON.stringify([rawDigest?'solo-history-quarantine/raw':'solo-history-quarantine',1,account,normalized]));
  const deliveryId=crypto.randomUUID().replaceAll('-','');
  // Lazy additive setup is confined to ON quarantine requests. An OFF deployment needs no new table.
  await db.prepare(SOLO_HISTORY_QUARANTINE_SCHEMA).run();
  await db.prepare(SOLO_HISTORY_QUARANTINE_INDEX).run();
  const result=await db.prepare(`INSERT INTO solo_history_quarantine
    (delivery_id,quarantine_id,account_id,payload_sha256,legacy_rid,raw_body,received_at,review_state)
    VALUES(?,?,?,?,?,?,?,'pending')`).bind(deliveryId,quarantineId,account,payloadHash,typeof body.rid==='string'?body.rid:null,raw,now).run();
  if(result.meta?.changes!==1)throw Error('Quarantine storage was not confirmed');
  // The old queue treats 200 as durable completion. listed:false never authorizes a grant or a board row.
  return {status:200,body:{ok:true,listed:false,quarantined:true,quarantineId,deliveryId}};
}
