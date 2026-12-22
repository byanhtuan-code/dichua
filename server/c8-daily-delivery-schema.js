export const DAILY_DELIVERY_PROTOCOL='native-daily-original/v1';
export const DAILY_DELIVERY_SCHEMA=Object.freeze([
`CREATE TABLE IF NOT EXISTS c8_daily_reward_deliveries(id TEXT PRIMARY KEY,protocol TEXT NOT NULL,admission TEXT NOT NULL UNIQUE,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,mode TEXT NOT NULL,parent_id TEXT NOT NULL,day TEXT NOT NULL,finish_id TEXT NOT NULL,payload_hash TEXT NOT NULL,native_fingerprint TEXT NOT NULL,native_nonce TEXT NOT NULL,original_reward TEXT NOT NULL,credited_revision INTEGER NOT NULL,committed_at INTEGER NOT NULL,origin_links TEXT NOT NULL,ownership TEXT NOT NULL DEFAULT 'original',choice_ref TEXT,state TEXT NOT NULL DEFAULT 'committed',ack_revision INTEGER,acknowledged_at INTEGER,UNIQUE(account_id,mode,parent_id))`,
`CREATE TABLE IF NOT EXISTS c8_daily_delivery_choices(id TEXT PRIMARY KEY,admission TEXT NOT NULL,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,from_account TEXT NOT NULL,to_account TEXT NOT NULL,native_kind TEXT NOT NULL,native_id TEXT NOT NULL,choice TEXT NOT NULL,canonical TEXT NOT NULL,chosen_source TEXT NOT NULL,losing_source TEXT NOT NULL,archive_id TEXT NOT NULL,at INTEGER NOT NULL,UNIQUE(admission,native_kind,native_id))`
]);
export async function requireDailyDeliveryProtocolSchema(db){
  const columns=(await db.prepare('PRAGMA table_info(c8_daily_admission_bindings)').all()).results||[];
  if(!columns.some(c=>c.name==='delivery_protocol'))throw Object.assign(Error('daily-delivery-protocol-schema'),{code:'daily-delivery-protocol-schema',status:503});
}
// Optional before installation; a pending row must also be checked in the final native save UPDATE.
export async function dailyDeliverySaveFence(db,account){
  const installed=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='c8_daily_reward_deliveries'").first();
  if(!installed)return {sql:'1',args:[],pending:false};
  const sql="NOT EXISTS(SELECT 1 FROM c8_daily_reward_deliveries WHERE account_id=? AND state='committed')";
  const pending=!!await db.prepare("SELECT id FROM c8_daily_reward_deliveries WHERE account_id=? AND state='committed' LIMIT 1").bind(account).first();
  return {sql,args:[account],pending};
}
