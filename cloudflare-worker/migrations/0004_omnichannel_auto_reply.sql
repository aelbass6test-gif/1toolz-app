CREATE TABLE IF NOT EXISTS omnichannel_auto_state (
  store_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  last_swept_at TEXT,
  cooldown_until INTEGER NOT NULL DEFAULT 0,
  sent_ts_json TEXT NOT NULL DEFAULT '[]',
  processed_ids_json TEXT NOT NULL DEFAULT '[]',
  users_by_media_json TEXT NOT NULL DEFAULT '{}',
  last_run_json TEXT,
  token_error_json TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (store_id, channel)
);

CREATE TABLE IF NOT EXISTS omnichannel_auto_locks (
  lock_key TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_omni_locks_created
  ON omnichannel_auto_locks(created_at);

CREATE TABLE IF NOT EXISTS omnichannel_auto_logs (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  media_id TEXT,
  external_id TEXT,
  sender_id TEXT,
  sender_name TEXT,
  inbound_text TEXT,
  matched_keyword TEXT,
  rule_id TEXT,
  status TEXT NOT NULL,
  action_detail TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_omni_logs_store_date
  ON omnichannel_auto_logs(store_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_omni_logs_store_chan_date
  ON omnichannel_auto_logs(store_id, channel, created_at DESC);
