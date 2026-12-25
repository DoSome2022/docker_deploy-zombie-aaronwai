-- aaronwai schema (PostgreSQL)。Idempotent：由 ensureSchema() 在 advisory lock 交易內整檔執行。
-- 變更慣例：只做可重複的附加變更（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS /
-- ALTER TABLE ... ADD COLUMN IF NOT EXISTS）；破壞性變更另行手動 SQL。

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  legacy_id TEXT UNIQUE,
  user_login TEXT,
  email TEXT,
  email_norm TEXT UNIQUE,
  display_name TEXT NOT NULL,
  slug TEXT UNIQUE,
  password_hash TEXT,
  status TEXT NOT NULL,
  bio TEXT,
  avatar TEXT,
  url TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  PRIMARY KEY (user_id, role_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE IF NOT EXISTS content (
  id TEXT PRIMARY KEY,
  legacy_id TEXT UNIQUE,
  type TEXT NOT NULL,
  slug TEXT NOT NULL,
  public_path TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  body_html TEXT NOT NULL,
  excerpt TEXT,
  status TEXT NOT NULL,
  author_id TEXT,
  published_at TEXT,
  published_local TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  comment_status TEXT,
  meta_title TEXT,
  meta_description TEXT,
  image_url TEXT,
  image_alt TEXT,
  image_caption TEXT,
  views INTEGER,
  read_minutes INTEGER,
  members_only INTEGER NOT NULL DEFAULT 0,
  sticky INTEGER NOT NULL DEFAULT 0,
  metadata TEXT,
  FOREIGN KEY (author_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS content_revisions (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body_html TEXT NOT NULL,
  excerpt TEXT,
  meta_title TEXT,
  meta_description TEXT,
  image_url TEXT,
  image_alt TEXT,
  image_caption TEXT,
  categories TEXT,
  tags TEXT,
  status TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  FOREIGN KEY (content_id) REFERENCES content(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS revisions_content ON content_revisions(content_id, created_at);
CREATE INDEX IF NOT EXISTS content_status_date ON content(status, type, published_local);

CREATE TABLE IF NOT EXISTS taxonomies (
  id TEXT PRIMARY KEY,
  legacy_id TEXT,
  kind TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  color TEXT,
  UNIQUE(kind, slug)
);

CREATE TABLE IF NOT EXISTS content_taxonomies (
  content_id TEXT NOT NULL,
  taxonomy_id TEXT NOT NULL,
  PRIMARY KEY (content_id, taxonomy_id),
  FOREIGN KEY (content_id) REFERENCES content(id) ON DELETE CASCADE,
  FOREIGN KEY (taxonomy_id) REFERENCES taxonomies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  legacy_id TEXT UNIQUE,
  original_path TEXT UNIQUE,
  storage_key TEXT,
  mime_type TEXT,
  bytes INTEGER,
  hash TEXT,
  width INTEGER,
  height INTEGER,
  alt TEXT,
  caption TEXT,
  metadata TEXT
);

CREATE TABLE IF NOT EXISTS content_media (
  content_id TEXT NOT NULL,
  media_id TEXT NOT NULL,
  usage TEXT NOT NULL,
  PRIMARY KEY (content_id, media_id, usage),
  FOREIGN KEY (content_id) REFERENCES content(id) ON DELETE CASCADE,
  FOREIGN KEY (media_id) REFERENCES media(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  legacy_id TEXT UNIQUE,
  content_id TEXT NOT NULL,
  parent_id TEXT,
  user_id TEXT,
  author_snapshot TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (content_id) REFERENCES content(id),
  FOREIGN KEY (parent_id) REFERENCES comments(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS comments_content ON comments(content_id, status, created_at);

CREATE TABLE IF NOT EXISTS membership_plans (
  id TEXT PRIMARY KEY,
  legacy_id TEXT UNIQUE,
  name TEXT NOT NULL,
  rules TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL,
  starts_at TEXT,
  expires_at TEXT,
  provider_subscription_id TEXT UNIQUE,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (plan_id) REFERENCES membership_plans(id)
);

CREATE TABLE IF NOT EXISTS payment_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  subscription_ref TEXT,
  status TEXT NOT NULL,
  payload TEXT,
  processed_at TEXT,
  UNIQUE(provider, event_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS url_mappings (
  id TEXT PRIMARY KEY,
  source_path TEXT UNIQUE NOT NULL,
  target_path TEXT,
  action TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  CHECK (
    (action = 'redirect' AND target_path IS NOT NULL AND status_code IN (301, 302, 307, 308))
    OR (action = 'gone' AND target_path IS NULL AND status_code = 410)
    OR (action = 'serve' AND status_code = 200)
  )
);

CREATE TABLE IF NOT EXISTS migration_items (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  target_id TEXT,
  batch_id TEXT NOT NULL,
  status TEXT NOT NULL,
  checksum TEXT,
  error TEXT,
  UNIQUE(source_type, source_id)
);

CREATE TABLE IF NOT EXISTS form_submissions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  dedupe_key TEXT UNIQUE
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limit_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bucket TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS rate_limit_bucket ON rate_limit_events(bucket, created_at);

CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  created_at TEXT NOT NULL
);

-- 相容性 patch（早期開發庫補欄）
ALTER TABLE content ADD COLUMN IF NOT EXISTS sticky INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS user_login TEXT;
