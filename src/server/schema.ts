/** Tables. Every table in WALLED_TABLES carries account_id and gets the row rules in db.ts. */

export const WALLED_TABLES = [
  "customers", "conversations", "messages", "drafts", "sent_messages", "outbox", "articles", "audit", "alerts", "inbound_seen", "conversation_tags", "notes", "saved_replies", "merges", "reply_claims", "article_versions", "passages", "answer_reviews", "account_settings", "teams", "team_members", "routing_rules", "routing_log", "email_ids", "attachments", "mailboxes", "signatures", "consents", "channel_optouts", "action_runs", "action_limits", "connectors", "custom_actions", "webhooks", "webhook_log", "custom_fields", "forms", "model_calls", "suppressions", "api_keys", "erasures",
] as const;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS accounts (
  id serial PRIMARY KEY,
  name text NOT NULL,
  chat_key text NOT NULL UNIQUE,
  text_line text UNIQUE,
  hours_line text,
  web_chat_mode text NOT NULL DEFAULT 'answer' CHECK (web_chat_mode IN ('answer','draft')),
  tone text,
  never_say text[] NOT NULL DEFAULT '{}',
  always_person text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS channel_lines (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  channel text NOT NULL,
  line text NOT NULL,
  UNIQUE (channel, line)
);
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','admin','agent','read_only')),
  active boolean NOT NULL DEFAULT true,
  totp_secret_enc text,
  totp_enabled boolean NOT NULL DEFAULT false,
  totp_last_step bigint,
  recovery_hashes text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id),
  account_id int NOT NULL REFERENCES accounts(id),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ip text
);
CREATE TABLE IF NOT EXISTS sso_configs (
  id serial PRIMARY KEY,
  account_id int NOT NULL UNIQUE REFERENCES accounts(id),
  issuer text NOT NULL,
  client_id text NOT NULL,
  client_secret_enc text NOT NULL,
  required boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS sso_states (
  state_hash text PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  nonce text NOT NULL,
  verifier text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS customers (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  name text, email text, phone text,
  opt_out_email boolean NOT NULL DEFAULT false,
  opt_out_text boolean NOT NULL DEFAULT false,
  email_bounced boolean NOT NULL DEFAULT false,
  timezone text,
  fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  bounce_reason text,
  merged_into int REFERENCES customers(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_email ON customers (account_id, lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS customers_phone ON customers (account_id, phone) WHERE phone IS NOT NULL;
CREATE TABLE IF NOT EXISTS conversations (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  channel text NOT NULL CHECK (channel ~ '^[a-z][a-z0-9_]{1,19}$'),
  visitor_key text NOT NULL,
  customer_id int REFERENCES customers(id),
  visitor_name text, visitor_email text, visitor_phone text,
  verified_identity jsonb,
  imported_from text,
  subject text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','waiting_us','waiting_customer','solved','closed')),
  assigned_to int REFERENCES users(id),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  due_at timestamptz,
  snoozed_until timestamptz,
  junk boolean NOT NULL DEFAULT false,
  team_id int,
  handoff jsonb,
  suggestion jsonb,
  escalated_for int,
  warned_for int,
  missed_for int,
  solved_at timestamptz,
  csat int,
  csat_asked_at timestamptz,
  merged_into int REFERENCES conversations(id),
  summary text,
  summary_at timestamptz,
  taken_over_by int REFERENCES users(id),
  needs_person boolean NOT NULL DEFAULT false,
  ai_paused boolean NOT NULL DEFAULT false,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, channel, visitor_key)
);
CREATE TABLE IF NOT EXISTS messages (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  conversation_id int NOT NULL REFERENCES conversations(id),
  sender text NOT NULL CHECK (sender IN ('customer','ai','person','system')),
  body text NOT NULL,
  source_article_id int,
  source_passage text,
  note text,
  full_body text,
  html_safe text,
  cc text[],
  email_message_id text,
  provider_id text,
  delivery text,
  delivery_at timestamptz,
  delivery_note text,
  media jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS drafts (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  conversation_id int NOT NULL REFERENCES conversations(id),
  in_reply_to int,
  body text NOT NULL,
  made_by text NOT NULL CHECK (made_by IN ('model','person','system')),
  source_article_id int,
  source_passage text,
  unsupported text[],
  cc text[],
  send_at timestamptz,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','scheduled','sent','discarded','superseded','refused')),
  approved_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);
CREATE TABLE IF NOT EXISTS sent_messages (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  send_key text NOT NULL UNIQUE,
  channel text NOT NULL,
  recipient text NOT NULL,
  status text NOT NULL DEFAULT 'claimed' CHECK (status IN ('claimed','sent','refused','failed')),
  provider_id text,
  user_id int,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS outbox (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  channel text NOT NULL,
  recipient text NOT NULL,
  subject text,
  body text NOT NULL,
  carrier text NOT NULL DEFAULT 'catcher',
  cc text[],
  headers jsonb,
  attachments jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS articles (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  title text NOT NULL,
  body text NOT NULL,
  state text NOT NULL DEFAULT 'live' CHECK (state IN ('draft','live')),
  version int NOT NULL DEFAULT 1,
  source text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS article_versions (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  article_id int NOT NULL REFERENCES articles(id),
  version int NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  state text NOT NULL,
  saved_by text NOT NULL,
  saved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (article_id, version)
);
CREATE TABLE IF NOT EXISTS passages (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  article_id int NOT NULL REFERENCES articles(id),
  ord int NOT NULL,
  body text NOT NULL,
  embedding float8[],
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', body)) STORED
);
CREATE INDEX IF NOT EXISTS passages_tsv ON passages USING gin (tsv);
CREATE TABLE IF NOT EXISTS answer_reviews (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  message_id int,
  conversation_id int,
  question text NOT NULL,
  answer text NOT NULL,
  article_id int,
  reason text,
  kind text NOT NULL CHECK (kind IN ('wrong','gap','sample')),
  verdict text CHECK (verdict IN ('right','wrong')),
  reviewed_at timestamptz,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  action text NOT NULL,
  conversation_id int,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  detail_text text,
  prev_hash text,
  hash text,
  erased boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS alerts (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  kind text NOT NULL,
  body text NOT NULL,
  conversation_id int,
  carrier text NOT NULL DEFAULT 'in-app',
  seen boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS conversation_tags (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  conversation_id int NOT NULL REFERENCES conversations(id),
  tag text NOT NULL,
  UNIQUE (conversation_id, tag)
);
CREATE TABLE IF NOT EXISTS notes (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  conversation_id int NOT NULL REFERENCES conversations(id),
  user_id int NOT NULL REFERENCES users(id),
  author text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS saved_replies (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  title text NOT NULL,
  body text NOT NULL,
  UNIQUE (account_id, title)
);
CREATE TABLE IF NOT EXISTS merges (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  kind text NOT NULL CHECK (kind IN ('customer','ticket')),
  from_id int NOT NULL,
  into_id int NOT NULL,
  detail jsonb NOT NULL,
  user_id int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz
);
CREATE TABLE IF NOT EXISTS reply_claims (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  conversation_id int NOT NULL REFERENCES conversations(id),
  in_reply_to int NOT NULL,
  user_id int NOT NULL,
  user_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, in_reply_to)
);
CREATE TABLE IF NOT EXISTS account_settings (
  id serial PRIMARY KEY,
  account_id int NOT NULL UNIQUE REFERENCES accounts(id),
  timezone text NOT NULL DEFAULT 'UTC',
  hours jsonb,
  holidays text[] NOT NULL DEFAULT '{}',
  first_reply_minutes int,
  resolve_minutes int,
  warn_fraction real NOT NULL DEFAULT 0.8,
  escalate_after_minutes int,
  ask_satisfaction boolean NOT NULL DEFAULT false,
  ack_text text,
  ack_approved_by int,
  ack_approved_at timestamptz,
  undo_seconds int NOT NULL DEFAULT 0,
  quiet_start text,
  quiet_end text,
  stop_text text,
  stop_approved_by int,
  stop_approved_at timestamptz,
  idle_minutes int,
  allowed_networks text[] NOT NULL DEFAULT '{}',
  retention_days int,
  identity_secret_enc text,
  identity_secret_at timestamptz
);
CREATE TABLE IF NOT EXISTS teams (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  name text NOT NULL,
  assign_method text NOT NULL DEFAULT 'none' CHECK (assign_method IN ('none','round_robin','least_busy')),
  last_assigned int,
  UNIQUE (account_id, name)
);
CREATE TABLE IF NOT EXISTS team_members (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  team_id int NOT NULL REFERENCES teams(id),
  user_id int NOT NULL REFERENCES users(id),
  UNIQUE (team_id, user_id)
);
CREATE TABLE IF NOT EXISTS routing_rules (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  ord int NOT NULL DEFAULT 0,
  name text NOT NULL,
  conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  actions jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS routing_log (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  conversation_id int NOT NULL REFERENCES conversations(id),
  message_id int,
  rule_id int,
  rule_name text NOT NULL,
  because text NOT NULL,
  did text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS email_ids (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  conversation_id int NOT NULL REFERENCES conversations(id),
  message_id text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('in','out')),
  UNIQUE (account_id, message_id)
);
CREATE TABLE IF NOT EXISTS attachments (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  conversation_id int NOT NULL REFERENCES conversations(id),
  message_id int REFERENCES messages(id),
  draft_id int REFERENCES drafts(id),
  filename text NOT NULL,
  mime text NOT NULL,
  size int NOT NULL,
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mailboxes (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  address text NOT NULL,
  imap_host text NOT NULL, imap_port int NOT NULL, imap_secure boolean NOT NULL DEFAULT true,
  smtp_host text NOT NULL, smtp_port int NOT NULL, smtp_secure boolean NOT NULL DEFAULT true,
  username text NOT NULL,
  password_enc text NOT NULL,
  last_uid int NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  last_checked timestamptz,
  last_error text,
  UNIQUE (account_id, address)
);
CREATE TABLE IF NOT EXISTS signatures (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  owner_kind text NOT NULL CHECK (owner_kind IN ('person','team')),
  owner_id int NOT NULL,
  body text NOT NULL,
  UNIQUE (account_id, owner_kind, owner_id)
);
CREATE TABLE IF NOT EXISTS consents (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  channel text NOT NULL,
  address text NOT NULL,
  how text NOT NULL,
  words text,
  recorded_by text NOT NULL,
  given_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_how text
);
CREATE INDEX IF NOT EXISTS consents_address ON consents (account_id, channel, address);
CREATE TABLE IF NOT EXISTS channel_optouts (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  channel text NOT NULL,
  address text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, channel, address)
);
CREATE TABLE IF NOT EXISTS action_runs (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  conversation_id int NOT NULL REFERENCES conversations(id),
  action text NOT NULL,
  input jsonb NOT NULL,
  preview text NOT NULL,
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','running','done','failed','cancelled')),
  proposed_by text NOT NULL,
  approved_by int,
  approved_at timestamptz,
  result jsonb,
  said text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE TABLE IF NOT EXISTS action_limits (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  action text NOT NULL,
  max_amount numeric,
  max_per_day int,
  UNIQUE (account_id, action)
);
CREATE TABLE IF NOT EXISTS connectors (
  id serial PRIMARY KEY,
  account_id int NOT NULL UNIQUE REFERENCES accounts(id),
  base_url text NOT NULL,
  secret_enc text NOT NULL
);
CREATE TABLE IF NOT EXISTS custom_actions (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  name text NOT NULL,
  label text NOT NULL,
  inputs jsonb NOT NULL DEFAULT '[]'::jsonb,
  url text NOT NULL,
  UNIQUE (account_id, name)
);
CREATE TABLE IF NOT EXISTS webhooks (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  url text NOT NULL,
  secret_enc text NOT NULL,
  events text[] NOT NULL,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS webhook_log (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  webhook_id int NOT NULL,
  event text NOT NULL,
  status int,
  ok boolean NOT NULL,
  error text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS custom_fields (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  key text NOT NULL,
  label text NOT NULL,
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text','number','date','choice')),
  choices text[],
  UNIQUE (account_id, key)
);
CREATE TABLE IF NOT EXISTS forms (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  name text NOT NULL,
  filename text NOT NULL,
  pdf bytea NOT NULL,
  blanks jsonb NOT NULL,
  links jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, name)
);
CREATE TABLE IF NOT EXISTS model_calls (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  conversation_id int,
  kind text NOT NULL,
  model text NOT NULL,
  input_tokens int NOT NULL DEFAULT 0,
  output_tokens int NOT NULL DEFAULT 0,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS suppressions (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  channel text NOT NULL,
  address_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, channel, address_hash)
);
CREATE TABLE IF NOT EXISTS api_keys (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  name text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  hint text NOT NULL,
  scopes text[] NOT NULL,
  created_by int NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE TABLE IF NOT EXISTS inbound_seen (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  provider_key text NOT NULL,
  conversation_id int,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, provider_key)
);
`;
