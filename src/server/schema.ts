/** Tables. Every table in WALLED_TABLES carries account_id and gets the row rules in db.ts. */

export const WALLED_TABLES = [
  "customers", "conversations", "messages", "drafts", "sent_messages", "outbox", "articles", "audit", "alerts", "inbound_seen", "conversation_tags", "notes", "saved_replies", "merges", "reply_claims", "article_versions", "passages", "answer_reviews", "account_settings", "teams", "team_members", "routing_rules", "routing_log",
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
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'owner'
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id),
  account_id int NOT NULL REFERENCES accounts(id),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS customers (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  name text, email text, phone text,
  opt_out_email boolean NOT NULL DEFAULT false,
  opt_out_text boolean NOT NULL DEFAULT false,
  merged_into int REFERENCES customers(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_email ON customers (account_id, lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS customers_phone ON customers (account_id, phone) WHERE phone IS NOT NULL;
CREATE TABLE IF NOT EXISTS conversations (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  channel text NOT NULL CHECK (channel IN ('web','email','text')),
  visitor_key text NOT NULL,
  customer_id int REFERENCES customers(id),
  visitor_name text, visitor_email text, visitor_phone text,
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
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','sent','discarded','superseded','refused')),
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
  kind text NOT NULL CHECK (kind IN ('wrong','gap')),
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
  detail jsonb NOT NULL DEFAULT '{}'::jsonb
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
  ask_satisfaction boolean NOT NULL DEFAULT false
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
CREATE TABLE IF NOT EXISTS inbound_seen (
  id serial PRIMARY KEY,
  account_id int NOT NULL REFERENCES accounts(id),
  provider_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, provider_key)
);
`;
