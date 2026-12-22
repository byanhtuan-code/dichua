// Proposed additive schema. Integration assigns a migration number; no live DDL runs here.
export const schema = [
  `CREATE TABLE coop_t7_runs (
    id TEXT PRIMARY KEY, room TEXT NOT NULL, host TEXT NOT NULL, start_key TEXT NOT NULL,
    build TEXT NOT NULL, rules TEXT NOT NULL, region TEXT NOT NULL, difficulty TEXT NOT NULL,
    roster TEXT NOT NULL, created_at INTEGER NOT NULL, started_at INTEGER,
    config_version TEXT NOT NULL, transport_key TEXT NOT NULL,
    closed_at INTEGER, close_reason TEXT, loss_detected_at INTEGER, checkpoint_seq INTEGER,
    UNIQUE(host, start_key))`,
  `CREATE TABLE coop_t7_members (
    run_id TEXT NOT NULL REFERENCES coop_t7_runs(id), uid TEXT NOT NULL,
    lineage INTEGER NOT NULL, accepted_at INTEGER, ended_at INTEGER, PRIMARY KEY(run_id, uid))`,
  `CREATE TABLE coop_t7_active (
    uid TEXT PRIMARY KEY, run_id TEXT NOT NULL,
    FOREIGN KEY(run_id, uid) REFERENCES coop_t7_members(run_id, uid))`,
  `CREATE TABLE coop_t7_observations (
    run_id TEXT NOT NULL, reporter TEXT NOT NULL, subject TEXT NOT NULL,
    seq INTEGER NOT NULL, checkpoint TEXT NOT NULL, payload TEXT NOT NULL,
    received_at INTEGER NOT NULL, PRIMARY KEY(run_id, reporter, subject, seq),
    UNIQUE(run_id, reporter, subject, checkpoint),
    FOREIGN KEY(run_id, reporter) REFERENCES coop_t7_members(run_id, uid),
    FOREIGN KEY(run_id, subject) REFERENCES coop_t7_members(run_id, uid))`,
  `CREATE TABLE coop_t7_receipts (
    run_id TEXT NOT NULL, uid TEXT NOT NULL, receipt TEXT NOT NULL,
    at INTEGER NOT NULL, PRIMARY KEY(run_id, uid),
    FOREIGN KEY(run_id, uid) REFERENCES coop_t7_members(run_id, uid))`,
  // Inserting NULL into this table aborts the entire batch, including once markers.
  `CREATE TABLE coop_t7_guards (value INTEGER NOT NULL)`,
  `CREATE TABLE coop_t7_checkpoints (
    run_id TEXT NOT NULL REFERENCES coop_t7_runs(id), seq INTEGER NOT NULL, payload TEXT NOT NULL,
    received_at INTEGER NOT NULL, PRIMARY KEY(run_id,seq))`,
  `CREATE TABLE coop_t7_results (
    run_id TEXT NOT NULL, uid TEXT NOT NULL, checkpoint_seq INTEGER NOT NULL,
    payload TEXT NOT NULL, accepted_at INTEGER NOT NULL, PRIMARY KEY(run_id,uid),
    FOREIGN KEY(run_id,uid) REFERENCES coop_t7_members(run_id,uid))`,
  `CREATE TABLE coop_t7_result_submissions (
    run_id TEXT NOT NULL, uid TEXT NOT NULL, payload TEXT NOT NULL, at INTEGER NOT NULL,
    PRIMARY KEY(run_id,uid,payload), FOREIGN KEY(run_id,uid) REFERENCES coop_t7_members(run_id,uid))`,
  `CREATE TABLE coop_t7_ranked_runs (
    run_id TEXT PRIMARY KEY REFERENCES coop_t7_runs(id), composition INTEGER NOT NULL,
    difficulty TEXT NOT NULL, region TEXT NOT NULL, time_ms INTEGER NOT NULL, kills INTEGER NOT NULL,
    accepted_at INTEGER NOT NULL)`,
  `CREATE TABLE coop_t7_credit_proofs (
    run_id TEXT NOT NULL, uid TEXT NOT NULL, receipt_id TEXT NOT NULL, source_key TEXT NOT NULL,
    rev INTEGER NOT NULL, PRIMARY KEY(run_id,uid), UNIQUE(source_key),
    FOREIGN KEY(run_id,uid) REFERENCES coop_t7_members(run_id,uid))`,
  `CREATE INDEX coop_t7_board ON coop_t7_ranked_runs(composition,difficulty,region,time_ms DESC,kills DESC,run_id)`
];
