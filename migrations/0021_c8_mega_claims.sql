-- File-only typed Mega claims; native event_claims must exist first. No live execution authorized.
CREATE TABLE IF NOT EXISTS c8_mega_admissions(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,lineage TEXT NOT NULL,request_id TEXT NOT NULL,mode TEXT NOT NULL,region TEXT NOT NULL,catalog_revision TEXT NOT NULL,policy_revision TEXT NOT NULL,started_at INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'admitted',encounter_rev INTEGER NOT NULL DEFAULT 0,finish_id TEXT,payload_hash TEXT,native_nonce TEXT,native_run_id INTEGER,UNIQUE(account_id,request_id));
CREATE INDEX IF NOT EXISTS c8_mega_pending ON c8_mega_admissions(account_id,save_created,state,id);
CREATE TABLE IF NOT EXISTS c8_mega_encounters(id TEXT PRIMARY KEY,admission TEXT NOT NULL,entry_id TEXT NOT NULL,kind TEXT NOT NULL,native_slot INTEGER NOT NULL,spawn_sim_ms INTEGER NOT NULL,descriptor TEXT NOT NULL,issued_at INTEGER NOT NULL,UNIQUE(admission,entry_id),UNIQUE(admission,kind,native_slot));
CREATE TABLE IF NOT EXISTS c8_mega_claim_receipts(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,finish_id TEXT NOT NULL,payload_hash TEXT NOT NULL,native_run_id INTEGER NOT NULL,native_nonce TEXT NOT NULL,receipt TEXT NOT NULL,source_earned INTEGER NOT NULL DEFAULT 0,accepted_at INTEGER NOT NULL,UNIQUE(account_id,finish_id));
CREATE TABLE IF NOT EXISTS c8_boss_lineage_fences(account_id TEXT PRIMARY KEY,original_subject TEXT NOT NULL,used_at INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS c8_boss_spent AFTER UPDATE OF reward ON event_claims WHEN NEW.event='mega' AND NEW.kind='mega-stone' AND NEW.key='boss' AND NEW.reward<>'' BEGIN INSERT OR IGNORE INTO c8_boss_lineage_fences(account_id,original_subject,used_at) VALUES(NEW.account_id,NEW.account_id,NEW.at); END;

-- Native C7 producer30141d3a exact DDL; assembled here only, never executed against live storage.
CREATE TABLE IF NOT EXISTS c8_coop_finalizations (
 room TEXT NOT NULL, run TEXT NOT NULL, finish_id TEXT NOT NULL,
 account_id TEXT NOT NULL, original_host TEXT NOT NULL, admission_id TEXT NOT NULL,
 payload_hash TEXT NOT NULL, fence_json TEXT NOT NULL, nonce TEXT NOT NULL,
 accepted_at INTEGER NOT NULL, PRIMARY KEY(room,run), UNIQUE(account_id,finish_id)
);
CREATE TABLE IF NOT EXISTS c8_coop_admission_bindings(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,room TEXT NOT NULL,run TEXT NOT NULL,parent_key TEXT NOT NULL,native_json TEXT NOT NULL,UNIQUE(account_id,room,run));
CREATE TABLE IF NOT EXISTS c8_coop_claim_receipts(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,room TEXT NOT NULL,run TEXT NOT NULL,finish_id TEXT NOT NULL,payload_hash TEXT NOT NULL,native_nonce TEXT NOT NULL,receipt TEXT NOT NULL,source_earned INTEGER NOT NULL DEFAULT 0,accepted_at INTEGER NOT NULL,UNIQUE(account_id,finish_id),UNIQUE(room,run));
CREATE TABLE IF NOT EXISTS c8_coop_participants(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,room TEXT NOT NULL,run TEXT NOT NULL,parent_key TEXT NOT NULL,member_epoch INTEGER NOT NULL,admitted_at INTEGER NOT NULL,native_json TEXT NOT NULL,UNIQUE(account_id,room,run));
CREATE TABLE IF NOT EXISTS c8_coop_encounter_participants(instance TEXT NOT NULL,participant_admission TEXT NOT NULL,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,room TEXT NOT NULL,run TEXT NOT NULL,host_admission TEXT NOT NULL,issued_at INTEGER NOT NULL,native_json TEXT NOT NULL,PRIMARY KEY(instance,participant_admission),UNIQUE(instance,account_id));
CREATE INDEX IF NOT EXISTS c8_coop_participant_instances ON c8_coop_encounter_participants(account_id,participant_admission,instance);

-- Native C2ef953 parent and typed Daily claims, file-only assembly.
CREATE TABLE IF NOT EXISTS c2_daily_training_attempts (
  account_id TEXT NOT NULL, request_id TEXT NOT NULL, attempt_id TEXT NOT NULL,
  created INTEGER NOT NULL, day TEXT NOT NULL, started_at INTEGER NOT NULL, config_json TEXT NOT NULL,
  finished_at INTEGER, cancelled_at INTEGER, time_s INTEGER, kills INTEGER, level INTEGER,
  flags TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(account_id, request_id), UNIQUE(account_id, attempt_id)
);
CREATE TABLE IF NOT EXISTS c2_daily_finishes (
  mode TEXT NOT NULL CHECK(mode IN ('daily-ranked','daily-training')),
  parent_id TEXT NOT NULL, account_id TEXT NOT NULL, created INTEGER NOT NULL,
  day TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER NOT NULL,
  finish_id TEXT NOT NULL, admission_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
  fingerprint TEXT NOT NULL, config_json TEXT NOT NULL, nonce TEXT NOT NULL UNIQUE,
  accepted INTEGER NOT NULL CHECK(accepted=1), flags TEXT NOT NULL CHECK(flags=''),
  PRIMARY KEY(mode, account_id, parent_id), UNIQUE(mode, account_id, finish_id)
);
CREATE TABLE IF NOT EXISTS c8_daily_admission_bindings(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,mode TEXT NOT NULL,parent_id TEXT NOT NULL,day TEXT NOT NULL,started_at INTEGER NOT NULL,config_json TEXT NOT NULL,UNIQUE(account_id,mode,parent_id));
CREATE TABLE IF NOT EXISTS c8_daily_claim_receipts(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,mode TEXT NOT NULL,parent_id TEXT NOT NULL,finish_id TEXT NOT NULL,payload_hash TEXT NOT NULL,native_fingerprint TEXT NOT NULL,native_nonce TEXT NOT NULL,receipt TEXT NOT NULL,source_earned INTEGER NOT NULL DEFAULT 0,accepted_at INTEGER NOT NULL,UNIQUE(account_id,finish_id),UNIQUE(account_id,mode,parent_id));
-- Immutable guest rights and actual native chosen-line provenance; file assembly only.
CREATE TABLE IF NOT EXISTS c8_coop_member_rights(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,room TEXT NOT NULL,run TEXT NOT NULL,origin_links TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'open',cancel_reason TEXT,cancelled_at INTEGER,ownership TEXT NOT NULL DEFAULT 'original',choice_ref TEXT,claim_id TEXT,claim_lineage TEXT,claimed_at INTEGER,UNIQUE(account_id,room,run));
CREATE TABLE IF NOT EXISTS c8_coop_choice_proofs(id TEXT PRIMARY KEY,admission TEXT NOT NULL,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,from_account TEXT NOT NULL,to_account TEXT NOT NULL,native_kind TEXT NOT NULL,native_id TEXT NOT NULL,choice TEXT NOT NULL,canonical TEXT NOT NULL,chosen_source TEXT NOT NULL,losing_source TEXT NOT NULL,archive_id TEXT NOT NULL,at INTEGER NOT NULL,UNIQUE(admission,native_kind,native_id));
CREATE TABLE IF NOT EXISTS c8_coop_member_claims(admission TEXT PRIMARY KEY,account_id TEXT NOT NULL,original_subject TEXT NOT NULL,save_created INTEGER NOT NULL,room TEXT NOT NULL,run TEXT NOT NULL,claim_id TEXT NOT NULL UNIQUE,claim_lineage TEXT NOT NULL,owner_proof TEXT NOT NULL,shared_admission TEXT NOT NULL,host_nonce TEXT NOT NULL,host_hash TEXT NOT NULL,facts_json TEXT NOT NULL,receipt TEXT NOT NULL,source_earned INTEGER NOT NULL DEFAULT 0,accepted_at INTEGER NOT NULL,UNIQUE(account_id,room,run));
