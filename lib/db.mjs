import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  assetUrl,
  decodeEntities,
  excerptText,
  loneShortcode,
  membersOnly,
  publicPathFromLink,
  readMinutes,
  slugify,
  stripTags,
} from "./html.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbPath = path.join(root, "data", "site.sqlite");
const exportDir = path.join(root, "data", "export");
export const uploadsDir = path.join(root, "data", "uploads");

const COLORS = {
  13: "#3335b7",
  2: "#7169fe",
  14: "#FF486A",
  6: "#8338ec",
  3: "#FF486A",
  5: "#fdd948",
  7: "#fb0699",
  1: "#596172",
  4: "#242323",
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  legacy_id TEXT UNIQUE,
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
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
`;

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(exportDir, name), "utf8"));
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 32).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored) return false;
  const [alg, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const got = crypto.scryptSync(password, salt, 32);
  const exp = Buffer.from(hash, "hex");
  if (got.length !== exp.length) return false;
  return crypto.timingSafeEqual(got, exp);
}

function adminPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  if (process.env.NODE_ENV === "production") {
    throw new Error("ADMIN_PASSWORD is required to seed production");
  }
  return "dev-admin-change-me";
}

function wipe(db) {
  for (const table of [
    "audit",
    "form_submissions",
    "migration_items",
    "url_mappings",
    "reset_tokens",
    "sessions",
    "payment_events",
    "memberships",
    "membership_plans",
    "comments",
    "content_media",
    "media",
    "content_taxonomies",
    "content",
    "taxonomies",
    "user_roles",
    "users",
    "roles",
    "settings",
  ]) {
    db.exec(`DELETE FROM ${table}`);
  }
}

const WIDGET_DEFAULTS = {
  popular_mode: "sticky",
  popular_count: "6",
  footer_popular_count: "5",
  popular_title: "熱門帖子",
  tagcloud_title: "標籤雲",
  site_title: "Aaron 世界",
  site_description: "Aaron 世界",
  home_meta_title: "Home Posts Slider - Aaron 世界",
  home_meta_description: "",
};

export const DEFAULT_NAV = [
  {
    label: "主頁",
    href: "#",
    children: [
      { label: "主題 帖子滑塊", href: "/" },
      { label: "主題 類別輪播", href: "/home-category-carousel/" },
      { label: "主題 網格：3列", href: "/home-3-columns/" },
      { label: "主題 廣告區", href: "/home-advertising-area/" },
      { label: "主標題最小", href: "/home-minimal/" },
      { label: "在帖子之間刊登廣告", href: "http://aaronwai.com/themes/wordpress/veenv2/home-3-columns/?ads=1" },
    ],
  },
  {
    label: "文章特色",
    href: "#",
    children: [
      { label: "發布格式", href: "#" },
      { label: "無邊全屏寬度", href: "/3-ideas-to-keep-you-healthy-and-strong/" },
      { label: "經典 沒邊欄", href: "/the-meaning-of-health-has-evolved-over-time/" },
    ],
  },
  { label: "標籤", href: "/category/lifestyle/" },
  { label: "筆者", href: "/author/admin/" },
  {
    label: "特色",
    href: "#",
    children: [
      { label: "April 2022 Review", href: "/april-2022-review/" },
      { label: "April 23rd 2022", href: "/april-23rd-2022/" },
      { label: "April 15th 2022", href: "/weekly-april-15th-2022/" },
      { label: "April 9th 2022", href: "/april-9th-2022/" },
      { label: "April 2nd 2022", href: "/weekly-april-2nd-2022/" },
      { label: "March 2022", href: "/march-2022/" },
      { label: "March 26th 2022", href: "/weekly-march-26th-2022/" },
      { label: "March 19th 2022", href: "/march-19th-2022/" },
      { label: "March 12th 2022", href: "/march-12th-2022/" },
      { label: "March 5th 2022", href: "/weekly-march-5th-2022/" },
      { label: "Feb 2022 Review", href: "/feb-2022-review/" },
      { label: "Yearly review 2021", href: "/yearly-review-2021/" },
    ],
  },
  { label: "聯繫", href: "/contact/" },
  {
    label: "付費會員",
    href: "#",
    children: [
      { label: "Your Profile", href: "/會員會籍戶口/your-profile/" },
      { label: "會員會籍戶口", href: "/會員會籍戶口/" },
      { label: "會員會籍程度", href: "/會員會籍戶口/會員會籍程度/" },
      { label: "會員會籍的發票", href: "/會員會籍戶口/會員會籍的發票/" },
      { label: "確認會員會籍", href: "/會員會籍戶口/確認會員會籍/" },
      { label: "會員會籍結帳", href: "/會員會籍戶口/會員會籍結帳/" },
      { label: "會員會籍取消", href: "/會員會籍戶口/會員會籍取消/" },
      { label: "會員會籍付款帳單", href: "/會員會籍戶口/會員會籍付款帳單/" },
    ],
  },
];

export const DEFAULT_FOOTER_MENU = [
  { label: "主頁", href: "/" },
  { label: "特色", href: "/features/" },
  { label: "條款和條件", href: "#" },
  { label: "聯繫", href: "/contact/" },
];

function ensureWidgetDefaults(db) {
  const put = db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
  for (const [key, value] of Object.entries(WIDGET_DEFAULTS)) put.run(key, value);
  // One-time migration from the first widget draft (manual 6/4) to the live
  // WordPress behaviour (sticky posts + latest posts, 6 sidebar / 5 footer).
  const migrated = db.prepare("SELECT value FROM settings WHERE key='widget_layout_v2'").get();
  if (!migrated) {
    const set = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
    set.run("popular_mode", WIDGET_DEFAULTS.popular_mode);
    set.run("popular_count", WIDGET_DEFAULTS.popular_count);
    set.run("footer_popular_count", WIDGET_DEFAULTS.footer_popular_count);
    set.run("widget_layout_v2", "1");
  }
}

function ensureColumn(db, table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function seed(db) {
  const current = db.prepare("SELECT value FROM settings WHERE key='seed_version'").get();
  // Local content may already have been written in the Next admin; only import the
  // WordPress export into an empty database so re-running never wipes local data.
  if (current) return;
  const posts = readJson("posts.json");
  const version = `wp-rest-${posts.length}-${fs.statSync(path.join(exportDir, "posts.json")).size}`;

  const pages = readJson("pages.json");
  const categories = readJson("categories.json");
  const tags = readJson("tags.json");
  const users = readJson("users.json");
  const comments = readJson("comments.json");
  const home = readJson("home.json");
  const gallery = readJson("gallery.json");
  const cardMeta = readJson("card-meta.json");
  const batch = version;
  const now = new Date().toISOString();

  wipe(db);
  ensureWidgetDefaults(db);
  const roleIds = { admin: crypto.randomUUID(), author: crypto.randomUUID(), subscriber: crypto.randomUUID() };
  const insertRole = db.prepare("INSERT INTO roles (id, name) VALUES (?, ?)");
  for (const name of ["admin", "author", "subscriber"]) insertRole.run(roleIds[name], name);

  const userByLegacy = new Map();
  const insertUser = db.prepare(
    `INSERT INTO users (id, legacy_id, email, email_norm, display_name, slug, password_hash, status, bio, avatar, url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
  );
  const insertUserRole = db.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)");
  for (const user of users) {
    const id = crypto.randomUUID();
    const isAdmin = String(user.id) === "1";
    const email = isAdmin ? process.env.ADMIN_EMAIL || "admin@aaronwai.local" : null;
    insertUser.run(
      id,
      String(user.id),
      email,
      email,
      user.name || user.slug,
      user.slug,
      isAdmin ? hashPassword(adminPassword()) : null,
      user.description || "",
      user.avatar || null,
      user.url || "",
      now,
    );
    insertUserRole.run(id, isAdmin ? roleIds.admin : roleIds.author);
    userByLegacy.set(String(user.id), id);
  }

  const taxByKey = new Map();
  const insertTax = db.prepare(
    `INSERT INTO taxonomies (id, legacy_id, kind, slug, name, description, color) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const cat of categories) {
    const id = crypto.randomUUID();
    insertTax.run(id, String(cat.id), "category", cat.slug, cat.name, cat.description || "", COLORS[cat.id] || "#FF486A");
    taxByKey.set(`category:${cat.id}`, id);
  }
  for (const tag of tags) {
    const id = crypto.randomUUID();
    const slug = decodeURIComponent(tag.slug);
    insertTax.run(id, String(tag.id), "tag", slug, tag.name, tag.description || "", "#FF486A");
    taxByKey.set(`tag:${tag.id}`, id);
  }

  const insertContent = db.prepare(
    `INSERT INTO content (
      id, legacy_id, type, slug, public_path, title, body_html, excerpt, status, author_id,
      published_at, published_local, created_at, updated_at, comment_status, meta_title, meta_description,
      image_url, image_alt, image_caption, views, read_minutes, members_only, sticky, metadata
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'publish', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertJoin = db.prepare("INSERT OR IGNORE INTO content_taxonomies (content_id, taxonomy_id) VALUES (?, ?)");
  const insertMedia = db.prepare(
    `INSERT OR IGNORE INTO media (id, legacy_id, original_path, storage_key, mime_type, bytes, hash, width, height, alt, caption, metadata)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)`,
  );
  const insertUse = db.prepare("INSERT OR IGNORE INTO content_media (content_id, media_id, usage) VALUES (?, ?, 'featured')");
  const insertMig = db.prepare(
    `INSERT INTO migration_items (id, source_type, source_id, target_id, batch_id, status, checksum, error)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const contentByLegacy = new Map();

  function addContent(item, type) {
    const id = crypto.randomUUID();
    const publicPath = publicPathFromLink(item.link);
    const body = item.content || "";
    const locked = type === "post" && membersOnly(`${item.excerpt || ""}\n${body.slice(0, 800)}`);
    const meta = cardMeta[publicPath] || {};
    const minutes = meta.read || (stripTags(body) ? readMinutes(body) : null);
    const shortcode = loneShortcode(body);
    const authorId = userByLegacy.get(String(item.author_id || "")) || null;
    const metadata = {
      shortcode,
      readSource: meta.read ? "baseline" : minutes ? "estimated" : null,
      srcset: item.srcset || [],
      featuredMedia: item.featured_media || null,
      parent: item.parent || 0,
    };
    insertContent.run(
      id,
      `${type}:${item.id}`,
      type,
      decodeURIComponent(item.slug),
      publicPath,
      item.title || "",
      body,
      item.excerpt || "",
      authorId,
      item.date_gmt ? `${item.date_gmt.replace(" ", "T")}Z` : null,
      item.date || null,
      item.date_gmt ? `${item.date_gmt.replace(" ", "T")}Z` : now,
      item.modified_gmt ? `${item.modified_gmt.replace(" ", "T")}Z` : item.modified || now,
      item.comment_status || "open",
      item.meta_title || null,
      item.meta_description || null,
      item.image || null,
      item.image_alt || "",
      item.image_caption || "",
      meta.views ?? null,
      minutes,
      locked ? 1 : 0,
      item.sticky ? 1 : 0,
      JSON.stringify(metadata),
    );
    for (const term of item.categories || []) {
      const tax = taxByKey.get(`category:${term.id}`);
      if (tax) insertJoin.run(id, tax);
    }
    for (const term of item.tags || []) {
      const tax = taxByKey.get(`tag:${term.id}`);
      if (tax) insertJoin.run(id, tax);
    }
    if (item.image) {
      const mediaId = crypto.randomUUID();
      let original = item.image;
      try {
        original = new URL(item.image).pathname;
      } catch {
        /* keep absolute */
      }
      insertMedia.run(
        mediaId,
        item.featured_media ? String(item.featured_media) : null,
        original,
        item.image,
        item.image_mime || null,
        item.image_width || null,
        item.image_height || null,
        item.image_alt || "",
        item.image_caption || "",
        JSON.stringify({ srcset: item.srcset || [], note: "bytes and hash not fetched; URL preserved" }),
      );
      const mediaRow = db.prepare("SELECT id FROM media WHERE original_path=?").get(original);
      if (mediaRow) insertUse.run(id, mediaRow.id);
    }
    insertMig.run(
      crypto.randomUUID(),
      type,
      String(item.id),
      id,
      batch,
      shortcode ? "blocked" : "implemented",
      sha256(`${item.title || ""}\n${body}`),
      shortcode ? `source shortcode [${shortcode}] was not expanded in the public export` : null,
    );
    contentByLegacy.set(`${type}:${item.id}`, id);
    if (type === "post") contentByLegacy.set(String(item.id), id);
  }

  for (const post of posts) addContent(post, "post");
  for (const page of pages) addContent(page, "page");

  const insertComment = db.prepare(
    `INSERT INTO comments (id, legacy_id, content_id, parent_id, user_id, author_snapshot, body, status, created_at)
     VALUES (?, ?, ?, NULL, ?, ?, ?, 'approved', ?)`,
  );
  const commentIds = new Map();
  for (const comment of comments) {
    const contentId = contentByLegacy.get(String(comment.post));
    if (!contentId) {
      insertMig.run(crypto.randomUUID(), "comment", String(comment.id), null, batch, "blocked", null, "parent post missing");
      continue;
    }
    const id = crypto.randomUUID();
    commentIds.set(String(comment.id), { id, parent: comment.parent });
    insertComment.run(
      id,
      String(comment.id),
      contentId,
      comment.author ? userByLegacy.get(String(comment.author)) || null : null,
      JSON.stringify({ name: comment.author_name || "訪客" }),
      comment.content || "",
      comment.date_gmt ? `${comment.date_gmt.replace(" ", "T")}Z` : now,
    );
    insertMig.run(crypto.randomUUID(), "comment", String(comment.id), id, batch, "implemented", sha256(comment.content || ""), null);
  }
  const setParent = db.prepare("UPDATE comments SET parent_id=? WHERE id=?");
  for (const row of commentIds.values()) {
    if (!row.parent) continue;
    const parent = commentIds.get(String(row.parent));
    if (parent) setParent.run(parent.id, row.id);
  }

  const putSetting = db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)");
  putSetting.run("popular_paths", JSON.stringify(home.popular.map((item) => item.path)));
  putSetting.run("gallery", JSON.stringify(gallery));
  putSetting.run("seed_version", version);
  putSetting.run(
    "home_rule",
    JSON.stringify({
      slider: "latest 6 published posts excluding uncategorized and members-only",
      grid: "latest published posts excluding technology, uncategorized, trading, and members-only; 6 per page",
      evidence: "matched live / and /page/2/ on 2026-11-20",
    }),
  );
  insertMig.run(
    crypto.randomUUID(),
    "gap",
    "pmpro-levels",
    null,
    batch,
    "blocked",
    null,
    "Paid Memberships Pro level catalog and prices were not in the public export. Checkout does not charge.",
  );
  insertMig.run(
    crypto.randomUUID(),
    "gap",
    "password-hash",
    null,
    batch,
    "blocked",
    null,
    "Original password hashes were not in the public REST export. Local admin uses ADMIN_PASSWORD.",
  );
  insertMig.run(
    crypto.randomUUID(),
    "gap",
    "gtm",
    null,
    batch,
    "blocked",
    null,
    "GTM Kit asset was present; container ID was not in the export, so no analytics tag is injected.",
  );
  insertMig.run(
    crypto.randomUUID(),
    "gap",
    "media-bytes",
    null,
    batch,
    "mapped",
    null,
    "Uploads stay on the original URL and /wp-content/uploads/* redirects there. Bytes and hashes were not copied.",
  );
}

export function getDb() {
  const slot = globalThis;
  if (!slot.__awDb) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("PRAGMA journal_mode = WAL");
    db.exec(SCHEMA);
    ensureColumn(db, "content", "sticky", "INTEGER NOT NULL DEFAULT 0");
    db.exec("BEGIN");
    try {
      seed(db);
      ensureWidgetDefaults(db);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    slot.__awDb = db;
  }
  return slot.__awDb;
}

function cards(rows) {
  const db = getDb();
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const marks = ids.map(() => "?").join(",");
  const terms = db
    .prepare(
      `SELECT ct.content_id, t.name, t.slug, t.color, t.kind FROM content_taxonomies ct
       JOIN taxonomies t ON t.id = ct.taxonomy_id WHERE ct.content_id IN (${marks})`,
    )
    .all(...ids);
  const counts = db
    .prepare(
      `SELECT content_id, count(*) AS n FROM comments WHERE status='approved' AND content_id IN (${marks}) GROUP BY content_id`,
    )
    .all(...ids);
  const termsBy = new Map();
  for (const term of terms) {
    const list = termsBy.get(term.content_id) || [];
    list.push(term);
    termsBy.set(term.content_id, list);
  }
  const countBy = new Map(counts.map((row) => [row.content_id, row.n]));
  return rows.map((row) => {
    const meta = JSON.parse(row.metadata || "{}");
    const attached = termsBy.get(row.id) || [];
    return {
      id: row.id,
      type: row.type,
      slug: row.slug,
      title: decodeEntities(row.title),
      path: row.public_path,
      excerpt: row.members_only ? "會員內容" : excerptText(row.excerpt || row.body_html || ""),
      image: assetUrl(row.image_url),
      imageAlt: decodeEntities(row.image_alt || row.title),
      caption: decodeEntities(stripTags(row.image_caption || "")),
      publishedLocal: row.published_local,
      readMinutes: row.read_minutes,
      views: row.views,
      membersOnly: !!row.members_only,
      sticky: !!row.sticky,
      authorName: row.author_name || "",
      authorSlug: row.author_slug || "",
      authorAvatar: row.author_avatar || null,
      authorBio: row.author_bio || "",
      categories: attached.filter((term) => term.kind === "category").map(publicTerm),
      tags: attached.filter((term) => term.kind === "tag").map(publicTerm),
      commentCount: countBy.get(row.id) || 0,
      body: row.body_html,
      status: row.status,
      commentStatus: row.comment_status,
      metaTitle: row.meta_title,
      metaDescription: row.meta_description,
      metadata: meta,
      legacyId: row.legacy_id,
      authorId: row.author_id,
      updatedAt: row.updated_at,
    };
  });
}

function publicTerm(term) {
  return { name: decodeEntities(term.name), slug: term.slug, color: term.color || "#FF486A" };
}

const CARD_SELECT = `SELECT c.*, u.display_name AS author_name, u.slug AS author_slug, u.avatar AS author_avatar, u.bio AS author_bio
  FROM content c LEFT JOIN users u ON u.id = c.author_id`;

export function sliderPosts() {
  const db = getDb();
  const rows = db
    .prepare(
      `${CARD_SELECT}
       WHERE c.type='post' AND c.status='publish' AND c.members_only=0
       AND NOT EXISTS (
         SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
         WHERE ct.content_id=c.id AND t.kind='category' AND t.slug='uncategorized'
       )
       ORDER BY c.published_local DESC LIMIT 6`,
    )
    .all();
  return cards(rows);
}

export function homePosts(page) {
  const db = getDb();
  const limit = 6;
  const offset = (Math.max(1, page) - 1) * limit;
  const where = `c.type='post' AND c.status='publish' AND c.members_only=0
    AND NOT EXISTS (
      SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
      WHERE ct.content_id=c.id AND t.kind='category' AND t.slug IN ('technology','uncategorized','trading')
    )`;
  const total = db.prepare(`SELECT count(*) AS c FROM content c WHERE ${where}`).get().c;
  const rows = db
    .prepare(`${CARD_SELECT} WHERE ${where} ORDER BY c.published_local DESC LIMIT ? OFFSET ?`)
    .all(limit, offset);
  return { rows: cards(rows), total, pageSize: limit };
}

export function latestPosts({ limit = 10, offset = 0, excludeUncategorized = false } = {}) {
  const db = getDb();
  const extra = excludeUncategorized
    ? `AND NOT EXISTS (
        SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
        WHERE ct.content_id=c.id AND t.kind='category' AND t.slug='uncategorized'
      )`
    : "";
  const where = `c.type='post' AND c.status='publish' AND c.members_only=0 ${extra}`;
  const total = db.prepare(`SELECT count(*) AS c FROM content c WHERE ${where}`).get().c;
  const rows = db.prepare(`${CARD_SELECT} WHERE ${where} ORDER BY c.published_local DESC LIMIT ? OFFSET ?`).all(limit, offset);
  return { rows: cards(rows), total, pageSize: limit };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function textMatchesTerm(text, term) {
  const value = String(text || "");
  if (/^[A-Za-z0-9_]+$/.test(term)) {
    // Match whole ASCII words like the live site (so "AI" does not match "Daily").
    const re = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(term)}(?![A-Za-z0-9_])`, "i");
    return re.test(value);
  }
  return value.toLowerCase().includes(term.toLowerCase());
}

function imgSearchText(html) {
  const tags = String(html || "").match(/<img\b[^>]*>/gi) || [];
  return tags
    .map((tag) => (tag.match(/(?:src|data-src|data-srcset|srcset|alt|title)\s*=\s*["'][^"']*["']/gi) || []).join(" "))
    .join(" ");
}

function searchPosts(query) {
  const page = Math.max(1, query.page || 1);
  const pageSize = query.pageSize || 10;
  const terms = String(query.search || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const rows = getDb()
    .prepare(
      `${CARD_SELECT}
       WHERE c.status='publish'
       AND ((c.type='post' AND c.members_only=0) OR (c.type='page' AND c.public_path NOT LIKE '/會員會籍戶口/%'))
       ORDER BY c.published_local DESC`,
    )
    .all();
  const posts = cards(rows);
  if (!terms.length) return { rows: posts.slice((page - 1) * pageSize, page * pageSize), total: posts.length, pageSize };
  // Mirror the live WordPress search index: visible text plus image attributes,
  // case-insensitive substring matching; title matches rank first, then date desc.
  const withText = posts.map((post) => ({
    post,
    title: post.title.toLowerCase(),
    body: `${post.excerpt || ""} ${stripTags(post.body || "")} ${imgSearchText(post.body || "")}`.toLowerCase(),
  }));
  const matches = withText.filter((item) => terms.every((term) => item.title.includes(term) || item.body.includes(term)));
  const titleHits = matches.filter((item) => terms.every((term) => item.title.includes(term)));
  const rest = matches.filter((item) => !titleHits.includes(item));
  const sorted = [...titleHits, ...rest].map((item) => item.post);
  return { rows: sorted.slice((page - 1) * pageSize, page * pageSize), total: sorted.length, pageSize };
}

export function listPosts(query) {
  if (query.search != null) return searchPosts(query);
  const db = getDb();
  const page = Math.max(1, query.page || 1);
  const pageSize = query.pageSize || 10;
  // Live archive/search loops only show posts public visitors can access.
  const where = ["c.type='post'", "c.status='publish'", "c.members_only=0"];
  const params = [];
  if (query.category) {
    where.push(`EXISTS (SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
      WHERE ct.content_id=c.id AND t.kind='category' AND t.slug=?)`);
    params.push(query.category);
  }
  if (query.tag) {
    where.push(`EXISTS (SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
      WHERE ct.content_id=c.id AND t.kind='tag' AND t.slug=?)`);
    params.push(query.tag);
  }
  if (query.author) {
    where.push("u.slug=?");
    params.push(query.author);
  }
  if (query.month) {
    where.push("c.published_local LIKE ?");
    params.push(`${query.month}%`);
  }
  const sqlWhere = where.join(" AND ");
  const total = db
    .prepare(`SELECT count(*) AS c FROM content c LEFT JOIN users u ON u.id=c.author_id WHERE ${sqlWhere}`)
    .get(...params).c;
  const rows = db
    .prepare(`${CARD_SELECT} WHERE ${sqlWhere} ORDER BY c.published_local DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize);
  return { rows: cards(rows), total, pageSize };
}

export function stickyTimelinePosts(page = 1, pageSize = 12) {
  const db = getDb();
  const safePage = Math.max(1, page);
  const stickyRows = db
    .prepare(`${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.sticky=1 ORDER BY c.published_local DESC`)
    .all();
  const allRows = db
    .prepare(`${CARD_SELECT} WHERE c.type='post' AND c.status='publish' ORDER BY c.published_local DESC`)
    .all();
  const rows = [...stickyRows, ...allRows];
  const slice = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  return { rows: cards(slice), total: rows.length, pageSize };
}

export function twoColumnPosts(page = 1) {
  const db = getDb();
  const safePage = Math.max(1, page);
  const pageSize = 6;
  const stickyRows = db
    .prepare(`${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.members_only=0 AND c.sticky=1 ORDER BY c.published_local DESC`)
    .all();
  const allRows = db
    .prepare(`${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.members_only=0 ORDER BY c.published_local DESC`)
    .all();
  const total = allRows.length;
  const slice = safePage === 1 ? [...stickyRows, ...allRows.slice(0, pageSize)] : allRows.slice((safePage - 1) * pageSize, safePage * pageSize);
  return { rows: cards(slice), total, pageSize };
}

export function minimalPosts(page = 1, pageSize = 10) {
  const db = getDb();
  const safePage = Math.max(1, page);
  const where = `c.type='post' AND c.status='publish' AND c.members_only=0
    AND NOT EXISTS (
      SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
      WHERE ct.content_id=c.id AND t.kind='category' AND t.slug IN ('uncategorized','video')
    )
    AND EXISTS (
      SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
      WHERE ct.content_id=c.id AND t.kind='category' AND t.slug != 'trading'
    )`;
  const total = db.prepare(`SELECT count(*) AS c FROM content c WHERE ${where}`).get().c;
  const rows = db
    .prepare(`${CARD_SELECT} WHERE ${where} ORDER BY c.published_local DESC LIMIT ? OFFSET ?`)
    .all(pageSize, (safePage - 1) * pageSize);
  return { rows: cards(rows), total, pageSize };
}

export function getByPath(pathname) {
  const db = getDb();
  const row = db.prepare(`${CARD_SELECT} WHERE c.public_path=?`).get(pathname);
  if (!row) return null;
  return cards([row])[0];
}

export function getById(id) {
  const db = getDb();
  const row = db.prepare(`${CARD_SELECT} WHERE c.id=?`).get(id);
  return row ? cards([row])[0] : null;
}

export function getMapping(pathname) {
  return getDb().prepare("SELECT source_path, target_path, action, status_code FROM url_mappings WHERE source_path=?").get(pathname);
}

export function wouldLoop(source, target) {
  const db = getDb();
  let current = target;
  const seen = new Set([source]);
  for (let i = 0; i < 8; i += 1) {
    if (!current || seen.has(current)) return true;
    seen.add(current);
    const row = db.prepare("SELECT target_path, action FROM url_mappings WHERE source_path=?").get(current);
    if (!row || row.action !== "redirect") return false;
    current = row.target_path;
  }
  return true;
}

const CLOUD_ORDER = ["mac", "uncategorized", "health", "trading", "travel", "lifestyle", "technology", "video", "music"];

export function listCategories() {
  const rows = getDb()
    .prepare(
      `SELECT t.id, t.legacy_id, t.slug, t.name, t.description, t.color,
        (SELECT count(*) FROM content_taxonomies ct JOIN content c ON c.id=ct.content_id
          WHERE ct.taxonomy_id=t.id AND c.type='post' AND c.status='publish') AS count
       FROM taxonomies t WHERE t.kind='category'`,
    )
    .all();
  const order = (slug) => {
    const index = CLOUD_ORDER.indexOf(slug);
    return index === -1 ? 1000 : index;
  };
  return rows
    .map((row) => ({ ...row, name: decodeEntities(row.name), description: row.description || "" }))
    .sort((a, b) => order(a.slug) - order(b.slug));
}

export function listTags() {
  return getDb()
    .prepare(
      `SELECT t.id, t.slug, t.name, t.description, t.color,
        (SELECT count(*) FROM content_taxonomies ct JOIN content c ON c.id=ct.content_id
          WHERE ct.taxonomy_id=t.id AND c.status='publish') AS count
       FROM taxonomies t WHERE t.kind='tag' ORDER BY t.name`,
    )
    .all()
    .map((row) => ({ ...row, name: decodeEntities(row.name), description: row.description || "" }));
}

export function listMonths() {
  return getDb()
    .prepare(
      `SELECT substr(published_local, 1, 7) AS ym, count(*) AS count
       FROM content WHERE type='post' AND status='publish' AND published_local IS NOT NULL
       GROUP BY ym ORDER BY ym DESC`,
    )
    .all();
}

export function setting(key) {
  return getDb().prepare("SELECT value FROM settings WHERE key=?").get(key)?.value ?? null;
}

function putSetting(key, value) {
  getDb()
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(key, value);
}

function clampCount(value, fallback) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, 20);
}

export function widgetSettings() {
  let manualPaths = [];
  try {
    const parsed = JSON.parse(setting("popular_paths") || "[]");
    manualPaths = (Array.isArray(parsed) ? parsed : []).map((item) => (typeof item === "string" ? item : item?.path)).filter(Boolean);
  } catch {
    manualPaths = [];
  }
  const mode = setting("popular_mode");
  return {
    mode: ["sticky", "views", "latest", "manual"].includes(mode) ? mode : "sticky",
    count: clampCount(setting("popular_count"), 6),
    footerCount: clampCount(setting("footer_popular_count"), 4),
    popularTitle: setting("popular_title") || WIDGET_DEFAULTS.popular_title,
    tagcloudTitle: setting("tagcloud_title") || WIDGET_DEFAULTS.tagcloud_title,
    manualPaths,
  };
}

function normalizeManualPath(raw) {
  let value = String(raw || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) {
    try {
      value = decodeURIComponent(new URL(value).pathname);
    } catch {
      /* keep raw */
    }
  }
  if (!value.startsWith("/")) {
    const row = getDb()
      .prepare("SELECT public_path FROM content WHERE type='post' AND (slug=? OR lower(slug)=lower(?) OR title=? OR public_path=?) LIMIT 1")
      .get(value, value, value, `/${value}/`);
    if (row) return row.public_path;
    value = `/${value}`;
  }
  if (!value.endsWith("/")) value = `${value}/`;
  return value;
}

export function saveWidgetSettings(actorId, input) {
  const mode = ["sticky", "views", "latest", "manual"].includes(input.mode) ? input.mode : "sticky";
  const count = clampCount(input.count, 6);
  const footerCount = clampCount(input.footerCount, 4);
  const popularTitle = String(input.popularTitle || "").trim().slice(0, 60) || WIDGET_DEFAULTS.popular_title;
  const tagcloudTitle = String(input.tagcloudTitle || "").trim().slice(0, 60) || WIDGET_DEFAULTS.tagcloud_title;
  const seen = new Set();
  const paths = [];
  for (const raw of Array.isArray(input.manualPaths) ? input.manualPaths : []) {
    if (!String(raw || "").trim()) continue;
    const item = normalizeManualPath(raw);
    if (item.includes("..")) throw new Error(`手動路徑不正確：${raw}`);
    if (seen.has(item)) continue;
    seen.add(item);
    paths.push(item);
  }
  putSetting("popular_mode", mode);
  putSetting("popular_count", String(count));
  putSetting("footer_popular_count", String(footerCount));
  putSetting("popular_title", popularTitle);
  putSetting("tagcloud_title", tagcloudTitle);
  putSetting("popular_paths", JSON.stringify(paths));
  audit(actorId, "widgets.update", mode);
}

export function popularPosts(limit) {
  const settings = widgetSettings();
  const max = clampCount(limit, settings.count);
  if (settings.mode === "sticky") {
    const db = getDb();
    const stickyRows = db
      .prepare(
        `${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.sticky=1
         ORDER BY c.published_local DESC LIMIT ?`,
      )
      .all(max);
    const rest = max - stickyRows.length;
    const latestRows =
      rest > 0
        ? db
            .prepare(
              `${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.sticky=0
               ORDER BY c.published_local DESC LIMIT ?`,
            )
            .all(rest)
        : [];
    return cards([...stickyRows, ...latestRows]);
  }
  if (settings.mode === "views") {
    const rows = getDb()
      .prepare(
        `${CARD_SELECT} WHERE c.type='post' AND c.status='publish'
         ORDER BY COALESCE(c.views, 0) DESC, c.published_local DESC LIMIT ?`,
      )
      .all(max);
    return cards(rows);
  }
  if (settings.mode === "latest") {
    const rows = getDb()
      .prepare(`${CARD_SELECT} WHERE c.type='post' AND c.status='publish' ORDER BY c.published_local DESC LIMIT ?`)
      .all(max);
    return cards(rows);
  }
  const posts = settings.manualPaths.map((item) => getByPath(item)).filter((post) => post && post.type === "post" && post.status === "publish");
  return posts.slice(0, max);
}

export function incrementViews(id) {
  const db = getDb();
  db.prepare("UPDATE content SET views=COALESCE(views, 0)+1 WHERE id=? AND type='post'").run(id);
  return db.prepare("SELECT views FROM content WHERE id=?").get(id)?.views ?? null;
}

export function relatedPosts(content, limit = 3) {
  const db = getDb();
  const rows = db
    .prepare(
      `${CARD_SELECT}
       WHERE c.type='post' AND c.status='publish' AND c.id != ?
       AND EXISTS (
         SELECT 1 FROM content_taxonomies a
         JOIN content_taxonomies b ON a.taxonomy_id = b.taxonomy_id
         JOIN taxonomies t ON t.id = a.taxonomy_id AND t.kind='category'
         WHERE a.content_id = c.id AND b.content_id = ?
       )
       ORDER BY c.published_local DESC LIMIT ?`,
    )
    .all(content.id, content.id, limit);
  return cards(rows);
}

export function adjacentPosts(content) {
  const db = getDb();
  const nextRow = db
    .prepare(
      `${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.published_local > ?
       ORDER BY c.published_local ASC LIMIT 1`,
    )
    .get(content.publishedLocal);
  const prevRow = db
    .prepare(
      `${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.published_local < ?
       ORDER BY c.published_local DESC LIMIT 1`,
    )
    .get(content.publishedLocal);
  return {
    next: nextRow ? cards([nextRow])[0] : null,
    prev: prevRow ? cards([prevRow])[0] : null,
  };
}

export function siteSettings() {
  return {
    siteTitle: setting("site_title") || "Aaron 世界",
    siteDescription: setting("site_description") || "Aaron 世界",
    homeMetaTitle: setting("home_meta_title") || "Home Posts Slider - Aaron 世界",
    homeMetaDescription: setting("home_meta_description") || "",
  };
}

export function saveSiteSettings(actorId, input) {
  const siteTitle = String(input.siteTitle || "").trim().slice(0, 120) || "Aaron 世界";
  const siteDescription = String(input.siteDescription || "").trim().slice(0, 300);
  const homeMetaTitle = String(input.homeMetaTitle || "").trim().slice(0, 160) || "Home Posts Slider - Aaron 世界";
  const homeMetaDescription = String(input.homeMetaDescription || "").trim().slice(0, 300);
  putSetting("site_title", siteTitle);
  putSetting("site_description", siteDescription);
  putSetting("home_meta_title", homeMetaTitle);
  putSetting("home_meta_description", homeMetaDescription);
  audit(actorId, "settings.update", "site");
}

function readMenuSetting(key, fallback) {
  try {
    const parsed = JSON.parse(setting(key) || "null");
    if (Array.isArray(parsed) && parsed.length) return parsed;
  } catch {
    /* fall back to default menu */
  }
  return fallback;
}

export function getNavMenu() {
  return readMenuSetting("nav_menu", DEFAULT_NAV);
}

export function getFooterMenu() {
  return readMenuSetting("footer_menu", DEFAULT_FOOTER_MENU);
}

export function menuToText(items) {
  const lines = [];
  for (const item of items || []) {
    lines.push(`${item.label} | ${item.href}`);
    for (const child of item.children || []) lines.push(`  ${child.label} | ${child.href}`);
  }
  return lines.join("\n");
}

export function parseMenuText(text) {
  const items = [];
  String(text || "")
    .split(/\r?\n/)
    .forEach((raw, index) => {
      if (!raw.trim()) return;
      const isChild = /^(\s{2,}|\t)/.test(raw);
      const line = raw.trim();
      const sep = line.indexOf("|");
      if (sep < 0) throw new Error(`第 ${index + 1} 行格式要係「標籤 | 連結」`);
      const label = line.slice(0, sep).trim();
      const href = line.slice(sep + 1).trim();
      if (!label || !href) throw new Error(`第 ${index + 1} 行缺少標籤或連結`);
      if (/^javascript:/i.test(href)) throw new Error(`第 ${index + 1} 行連結不正確`);
      if (isChild) {
        if (!items.length) throw new Error(`第 ${index + 1} 行係子項目但冇父項目`);
        const parent = items[items.length - 1];
        parent.children = parent.children || [];
        parent.children.push({ label, href });
      } else {
        items.push({ label, href });
      }
    });
  if (!items.length) throw new Error("選單唔可以空白");
  return items;
}

export function saveMenus(actorId, input) {
  const nav = parseMenuText(input.navText);
  const footer = parseMenuText(input.footerText);
  putSetting("nav_menu", JSON.stringify(nav));
  putSetting("footer_menu", JSON.stringify(footer));
  audit(actorId, "menus.update", "nav+footer");
}

export function gallery() {
  return JSON.parse(setting("gallery") || "[]");
}

export function getAuthor(slug) {
  const row = getDb().prepare("SELECT id, display_name, slug, bio, avatar, url FROM users WHERE slug=?").get(slug);
  return row || null;
}

export function commentsFor(contentId) {
  return getDb()
    .prepare(
      `SELECT id, parent_id, author_snapshot, body, created_at FROM comments
       WHERE content_id=? AND status='approved' ORDER BY created_at ASC`,
    )
    .all(contentId)
    .map((row) => {
      const snap = JSON.parse(row.author_snapshot || "{}");
      return { id: row.id, parentId: row.parent_id, name: snap.name || "訪客", body: row.body, createdAt: row.created_at };
    });
}

export function userByToken(token) {
  if (!token) return null;
  const row = getDb()
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.slug, u.avatar, u.bio, r.name AS role
       FROM sessions s
       JOIN users u ON u.id=s.user_id
       LEFT JOIN user_roles ur ON ur.user_id=u.id
       LEFT JOIN roles r ON r.id=ur.role_id
       WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.status='active'
       ORDER BY CASE r.name WHEN 'admin' THEN 0 WHEN 'author' THEN 1 ELSE 2 END
       LIMIT 1`,
    )
    .get(sha256(token), new Date().toISOString());
  return row || null;
}

export function login(identifier, password) {
  const key = String(identifier || "").trim().toLowerCase();
  const user = getDb()
    .prepare(
      `SELECT u.*, r.name AS role FROM users u
       LEFT JOIN user_roles ur ON ur.user_id=u.id
       LEFT JOIN roles r ON r.id=ur.role_id
       WHERE u.email_norm=? OR lower(u.slug)=? OR lower(u.display_name)=?
       ORDER BY CASE r.name WHEN 'admin' THEN 0 ELSE 1 END LIMIT 1`,
    )
    .get(key, key, key);
  if (!user || user.status !== "active" || !verifyPassword(password, user.password_hash)) return null;
  return user;
}

export function openSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  getDb()
    .prepare("INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at) VALUES (?, ?, ?, ?, NULL)")
    .run(crypto.randomUUID(), userId, sha256(token), expires);
  return token;
}

export function revokeToken(token) {
  if (!token) return;
  getDb().prepare("UPDATE sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL").run(new Date().toISOString(), sha256(token));
}

export function requestReset(identifier) {
  const key = String(identifier || "").trim().toLowerCase();
  const user = getDb()
    .prepare("SELECT id, email FROM users WHERE email_norm=? OR lower(slug)=? OR lower(display_name)=?")
    .get(key, key, key);
  if (!user) return null;
  const token = crypto.randomBytes(24).toString("hex");
  const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  getDb()
    .prepare("INSERT INTO reset_tokens (id, user_id, token_hash, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)")
    .run(crypto.randomUUID(), user.id, sha256(token), expires);
  return { token, email: user.email || null };
}

export function resetPassword(token, password) {
  const row = getDb()
    .prepare("SELECT id, user_id FROM reset_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at > ?")
    .get(sha256(token), new Date().toISOString());
  if (!row) return false;
  const now = new Date().toISOString();
  const db = getDb();
  db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hashPassword(password), row.user_id);
  db.prepare("UPDATE reset_tokens SET used_at=? WHERE id=?").run(now, row.id);
  db.prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").run(now, row.user_id);
  return true;
}

export function audit(userId, action, target) {
  getDb()
    .prepare("INSERT INTO audit (id, user_id, action, target, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(crypto.randomUUID(), userId, action, target || null, new Date().toISOString());
}

function assertPath(pathname) {
  if (!pathname.startsWith("/") || !pathname.endsWith("/") || pathname.includes("//") || pathname.includes("..")) {
    throw new Error("路徑必須以 / 開始和結束");
  }
}

export function saveContent(input, actorId) {
  const db = getDb();
  const now = new Date().toISOString();
  const slug = decodeURIComponent(input.slug || "").trim();
  const publicPath = input.publicPath;
  assertPath(publicPath);
  if (!input.title?.trim()) throw new Error("標題必填");
  if (!["post", "page"].includes(input.type)) throw new Error("類型不正確");
  if (!["publish", "draft", "future", "trash"].includes(input.status)) throw new Error("狀態不正確");
  const existing = input.id ? db.prepare("SELECT * FROM content WHERE id=?").get(input.id) : null;
  if (existing && existing.public_path !== publicPath) {
    if (wouldLoop(existing.public_path, publicPath)) throw new Error("轉址會形成迴圈");
    const clash = db.prepare("SELECT id FROM content WHERE public_path=? AND id!=?").get(publicPath, existing.id);
    if (clash) throw new Error("這個網址已經有內容");
    db.prepare(
      `INSERT INTO url_mappings (id, source_path, target_path, action, status_code)
       VALUES (?, ?, ?, 'redirect', 301)
       ON CONFLICT(source_path) DO UPDATE SET target_path=excluded.target_path, action='redirect', status_code=301`,
    ).run(crypto.randomUUID(), existing.public_path, publicPath);
  } else if (!existing) {
    const clash = db.prepare("SELECT id FROM content WHERE public_path=?").get(publicPath);
    if (clash) throw new Error("這篇文章不接受留言");
  }
  const id = existing?.id || crypto.randomUUID();
  const metadata = JSON.parse(existing?.metadata || "{}");
  metadata.shortcode = loneShortcode(input.body || "");
  const locked = input.membersOnly ? 1 : 0;
  const sticky = input.sticky ? 1 : 0;
  if (existing) {
    // Keep a baseline copy of the original only once; subsequent saves/restores
    // each add exactly one revision (the state being written).
    const hasRevisions = !!db.prepare("SELECT 1 FROM content_revisions WHERE content_id=? LIMIT 1").get(id);
    if (!hasRevisions && !input.skipBaseline) {
      saveRevision(db, id, actorId, "initial");
    }
    db.prepare(
      `UPDATE content SET type=?, slug=?, public_path=?, title=?, body_html=?, excerpt=?, status=?,
        published_local=?, published_at=?, updated_at=?, comment_status=?, members_only=?, sticky=?, metadata=?,
        meta_title=?, meta_description=?, image_url=?, image_alt=?, image_caption=?, read_minutes=? WHERE id=?`,
    ).run(
      input.type,
      slug,
      publicPath,
      input.title.trim(),
      input.body || "",
      input.excerpt || "",
      input.status,
      input.publishedLocal || existing.published_local,
      input.publishedLocal ? `${input.publishedLocal.replace(" ", "T")}Z` : existing.published_at,
      now,
      input.commentStatus || "open",
      locked,
      sticky,
      JSON.stringify(metadata),
      input.metaTitle || null,
      input.metaDescription || null,
      input.image || null,
      input.imageAlt || "",
      input.imageCaption || "",
      readMinutes(input.body || ""),
      id,
    );
  } else {
    db.prepare(
      `INSERT INTO content (
        id, legacy_id, type, slug, public_path, title, body_html, excerpt, status, author_id,
        published_at, published_local, created_at, updated_at, comment_status, meta_title, meta_description,
        image_url, image_alt, image_caption, views, read_minutes, members_only, sticky, metadata
      ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
    ).run(
      id,
      input.type,
      slug,
      publicPath,
      input.title.trim(),
      input.body || "",
      input.excerpt || "",
      input.status,
      actorId,
      input.publishedLocal ? `${input.publishedLocal.replace(" ", "T")}Z` : now,
      input.publishedLocal || now,
      now,
      now,
      input.commentStatus || "open",
      input.metaTitle || null,
      input.metaDescription || null,
      input.image || null,
      input.imageAlt || "",
      input.imageCaption || "",
      readMinutes(input.body || ""),
      locked,
      sticky,
      JSON.stringify(metadata),
    );
  }
  db.prepare("DELETE FROM content_taxonomies WHERE content_id=?").run(id);
  const findTax = db.prepare("SELECT id FROM taxonomies WHERE kind='category' AND slug=?");
  const addTax = db.prepare("INSERT OR IGNORE INTO content_taxonomies (content_id, taxonomy_id) VALUES (?, ?)");
  for (const slugName of input.categories || []) {
    const tax = findTax.get(slugName);
    if (tax) addTax.run(id, tax.id);
  }
  const findTag = db.prepare("SELECT id FROM taxonomies WHERE kind='tag' AND slug=?");
  const insertTag = db.prepare(
    "INSERT INTO taxonomies (id, legacy_id, kind, slug, name, description, color) VALUES (?, NULL, 'tag', ?, ?, '', '#FF486A')",
  );
  for (const tagSlug of input.tags || []) {
    const tax = findTag.get(String(tagSlug));
    if (tax) addTax.run(id, tax.id);
  }
  for (const rawName of input.newTags || []) {
    const name = String(rawName || "").trim();
    if (!name) continue;
    const tagSlug = slugify(name);
    if (!tagSlug) continue;
    let tax = findTag.get(tagSlug);
    if (!tax) {
      const tagId = crypto.randomUUID();
      insertTag.run(tagId, tagSlug, name);
      tax = { id: tagId };
    }
    addTax.run(id, tax.id);
  }
  saveRevision(db, id, actorId, input.note || (existing ? "save" : "create"));
  audit(actorId, existing ? "content.update" : "content.create", publicPath);
  return id;
}

function saveRevision(db, contentId, actorId, note) {
  const row = db.prepare("SELECT * FROM content WHERE id=?").get(contentId);
  if (!row) return null;
  const terms = db
    .prepare("SELECT t.kind, t.slug FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id WHERE ct.content_id=?")
    .all(contentId);
  const categories = terms.filter((term) => term.kind === "category").map((term) => term.slug);
  const tags = terms.filter((term) => term.kind === "tag").map((term) => term.slug);
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO content_revisions (
      id, content_id, title, body_html, excerpt, meta_title, meta_description,
      image_url, image_alt, image_caption, categories, tags, status, note, created_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    contentId,
    row.title,
    row.body_html,
    row.excerpt || "",
    row.meta_title || "",
    row.meta_description || "",
    row.image_url || "",
    row.image_alt || "",
    row.image_caption || "",
    JSON.stringify(categories),
    JSON.stringify(tags),
    row.status,
    note,
    new Date().toISOString(),
    actorId || null,
  );
  const old = db.prepare("SELECT id FROM content_revisions WHERE content_id=? ORDER BY created_at DESC LIMIT -1 OFFSET 30").all(contentId);
  for (const item of old) db.prepare("DELETE FROM content_revisions WHERE id=?").run(item.id);
  return id;
}

export function saveAutosave(input, actorId) {
  const db = getDb();
  if (!input.id) return null;
  const existing = db.prepare("SELECT id FROM content WHERE id=?").get(input.id);
  if (!existing) return null;
  const prev = db
    .prepare("SELECT id, title, body_html, excerpt FROM content_revisions WHERE content_id=? AND note='autosave'")
    .get(input.id);
  const now = new Date().toISOString();
  if (prev && prev.title === String(input.title || "") && prev.body_html === String(input.body || "") && (prev.excerpt || "") === String(input.excerpt || "")) {
    return { created_at: now, unchanged: true };
  }
  db.prepare("DELETE FROM content_revisions WHERE content_id=? AND note='autosave'").run(input.id);
  db.prepare(
    `INSERT INTO content_revisions (
      id, content_id, title, body_html, excerpt, meta_title, meta_description,
      image_url, image_alt, image_caption, categories, tags, status, note, created_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'autosave', ?, ?)`,
  ).run(
    crypto.randomUUID(),
    input.id,
    String(input.title || ""),
    String(input.body || ""),
    String(input.excerpt || ""),
    String(input.metaTitle || ""),
    String(input.metaDescription || ""),
    String(input.image || ""),
    String(input.imageAlt || ""),
    String(input.imageCaption || ""),
    JSON.stringify(Array.isArray(input.categories) ? input.categories : []),
    JSON.stringify(Array.isArray(input.tags) ? input.tags : []),
    String(input.status || "draft"),
    now,
    actorId || null,
  );
  return { created_at: now };
}

export function listRevisions(contentId) {
  return getDb()
    .prepare(
      `SELECT id, title, excerpt, status, note, created_at FROM content_revisions
       WHERE content_id=? ORDER BY created_at DESC LIMIT 50`,
    )
    .all(contentId);
}

export function getRevision(id) {
  const row = getDb().prepare("SELECT * FROM content_revisions WHERE id=?").get(id);
  if (!row) return null;
  return {
    ...row,
    categories: JSON.parse(row.categories || "[]"),
    tags: JSON.parse(row.tags || "[]"),
  };
}

export function restoreRevision(actorId, revisionId) {
  const revision = getRevision(revisionId);
  if (!revision) throw new Error("找不到修訂");
  const db = getDb();
  const row = db.prepare("SELECT * FROM content WHERE id=?").get(revision.content_id);
  if (!row) throw new Error("找不到文章");
  const terms = db
    .prepare("SELECT t.kind, t.slug FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id WHERE ct.content_id=?")
    .all(row.id);
  const currentCategories = terms.filter((t) => t.kind === "category").map((t) => t.slug).sort();
  const currentTags = terms.filter((t) => t.kind === "tag").map((t) => t.slug).sort();
  const same =
    row.title === revision.title &&
    (row.body_html || "") === (revision.body_html || "") &&
    (row.excerpt || "") === (revision.excerpt || "") &&
    (row.meta_title || "") === (revision.meta_title || "") &&
    (row.meta_description || "") === (revision.meta_description || "") &&
    (row.image_url || "") === (revision.image_url || "") &&
    (row.image_alt || "") === (revision.image_alt || "") &&
    (row.image_caption || "") === (revision.image_caption || "") &&
    (row.status || "") === (revision.status || "") &&
    JSON.stringify(currentCategories) === JSON.stringify([...revision.categories].sort()) &&
    JSON.stringify(currentTags) === JSON.stringify([...revision.tags].sort());
  if (same) {
    audit(actorId, "content.restore", row.public_path);
    return row.id;
  }
  const content = getById(row.id);
  if (!content) throw new Error("找不到文章");
  return saveContent(
    {
      id: content.id,
      type: content.type,
      slug: content.slug,
      publicPath: content.path,
      title: revision.title,
      body: revision.body_html,
      excerpt: revision.excerpt || "",
      status: revision.status || content.status,
      publishedLocal: content.publishedLocal || "",
      commentStatus: content.commentStatus || "open",
      membersOnly: content.membersOnly,
      sticky: content.sticky,
      categories: revision.categories,
      tags: revision.tags,
      newTags: [],
      metaTitle: revision.meta_title || "",
      metaDescription: revision.meta_description || "",
      image: revision.image_url || "",
      imageAlt: revision.image_alt || "",
      imageCaption: revision.image_caption || "",
      note: `restore:${revision.created_at}`,
      skipBaseline: true,
    },
    actorId,
  );
}

export function listAdminContent() {
  return getDb()
    .prepare(
      `SELECT id, type, title, public_path, status, published_local, members_only FROM content
       ORDER BY updated_at DESC LIMIT 200`,
    )
    .all()
    .map((row) => ({ ...row, title: decodeEntities(row.title) }));
}

export function saveTaxonomy(actorId, input) {
  const db = getDb();
  const kind = input.kind === "tag" ? "tag" : "category";
  const name = String(input.name || "").trim();
  const slug = String(input.slug || "").trim();
  if (!name) throw new Error("名稱必填");
  if (!slug || /[/?#\\]/.test(slug) || slug.includes("..")) throw new Error("Slug 不正確");
  const description = String(input.description || "");
  const color = kind === "category" && /^#[0-9a-fA-F]{3,8}$/.test(String(input.color || "")) ? String(input.color) : "#FF486A";
  if (input.id) {
    const existing = db.prepare("SELECT * FROM taxonomies WHERE id=?").get(input.id);
    if (!existing) throw new Error("找不到項目");
    const clash = db.prepare("SELECT id FROM taxonomies WHERE kind=? AND slug=? AND id!=?").get(existing.kind, slug, input.id);
    if (clash) throw new Error("Slug 已被使用");
    db.prepare("UPDATE taxonomies SET slug=?, name=?, description=?, color=? WHERE id=?").run(slug, name, description, color, input.id);
    audit(actorId, "taxonomy.update", `${existing.kind}:${slug}`);
    return input.id;
  }
  const clash = db.prepare("SELECT id FROM taxonomies WHERE kind=? AND slug=?").get(kind, slug);
  if (clash) throw new Error("Slug 已被使用");
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO taxonomies (id, legacy_id, kind, slug, name, description, color) VALUES (?, NULL, ?, ?, ?, ?, ?)").run(
    id,
    kind,
    slug,
    name,
    description,
    color,
  );
  audit(actorId, "taxonomy.create", `${kind}:${slug}`);
  return id;
}

export function deleteTaxonomy(actorId, id) {
  const db = getDb();
  const row = db.prepare("SELECT * FROM taxonomies WHERE id=?").get(id);
  if (!row) throw new Error("找不到項目");
  db.prepare("DELETE FROM taxonomies WHERE id=?").run(id);
  audit(actorId, "taxonomy.delete", `${row.kind}:${row.slug}`);
}

export function listMedia() {
  return getDb()
    .prepare(
      `SELECT m.*, (SELECT count(*) FROM content c WHERE c.image_url = m.original_path OR c.image_url = m.storage_key) AS uses
       FROM media m ORDER BY COALESCE(m.storage_key, m.original_path) DESC`,
    )
    .all()
    .map((row) => ({
      ...row,
      url: row.original_path?.startsWith("http") ? row.original_path : row.original_path || row.storage_key || "",
      alt: row.alt || "",
      caption: row.caption || "",
    }));
}

function detectUploadMime(data) {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.length >= 6) {
    const head = data.subarray(0, 6).toString("ascii");
    if (head === "GIF87a" || head === "GIF89a") return "image/gif";
  }
  if (data.length >= 12 && data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (data.length >= 12 && data.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = data.subarray(8, 12).toString("ascii");
    if (["avif", "avis", "mif1", "msf1"].includes(brand)) return "image/avif";
  }
  if (data.length >= 5 && data.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}

export function saveUploadedMedia(actorId, input) {
  const allowed = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/avif": "avif",
    "application/pdf": "pdf",
  };
  const mime = String(input.mimeType || "").toLowerCase();
  const ext = allowed[mime];
  if (!ext) throw new Error("只接受 JPG、PNG、GIF、WebP、AVIF 或 PDF");
  const data = input.data;
  if (!Buffer.isBuffer(data) || !data.length) throw new Error("檔案是空的");
  if (data.length > 10 * 1024 * 1024) throw new Error("檔案太大，上限 10MB");
  const detected = detectUploadMime(data);
  if (!detected) throw new Error("檔案內容唔係有效嘅圖片或 PDF");
  if (detected !== mime) throw new Error(`檔案類型同內容不符（實際係 ${detected}）`);
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const filename = `${crypto.randomBytes(6).toString("hex")}-${Date.now().toString(36)}.${ext}`;
  const storageKey = `${yyyy}/${mm}/${filename}`;
  const originalPath = `/wp-content/uploads/${storageKey}`;
  const fullPath = path.join(uploadsDir, storageKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, data);
  const id = crypto.randomUUID();
  getDb()
    .prepare(
      `INSERT INTO media (id, legacy_id, original_path, storage_key, mime_type, bytes, hash, width, height, alt, caption, metadata)
       VALUES (?, NULL, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`,
    )
    .run(
      id,
      originalPath,
      storageKey,
      mime,
      data.length,
      sha256(data),
      String(input.alt || ""),
      String(input.caption || ""),
      JSON.stringify({ uploadedAt: now.toISOString(), originalName: String(input.originalName || "").slice(0, 200), local: true }),
    );
  audit(actorId, "media.create", originalPath);
  return id;
}

export function updateMedia(actorId, id, input) {
  const db = getDb();
  const row = db.prepare("SELECT id FROM media WHERE id=?").get(id);
  if (!row) throw new Error("找不到媒體");
  db.prepare("UPDATE media SET alt=?, caption=? WHERE id=?").run(String(input.alt || ""), String(input.caption || ""), id);
  audit(actorId, "media.update", id);
}

export function deleteMedia(actorId, id) {
  const db = getDb();
  const row = db.prepare("SELECT * FROM media WHERE id=?").get(id);
  if (!row) throw new Error("找不到媒體");
  if (row.storage_key && !row.storage_key.startsWith("http")) {
    const target = path.resolve(uploadsDir, row.storage_key);
    if (target.startsWith(path.resolve(uploadsDir) + path.sep)) {
      fs.rmSync(target, { force: true });
    }
  }
  db.prepare("DELETE FROM content_media WHERE media_id=?").run(id);
  db.prepare("DELETE FROM media WHERE id=?").run(id);
  audit(actorId, "media.delete", row.original_path || id);
}

export function listAdminUsers() {
  return getDb()
    .prepare(
      `SELECT u.id, u.legacy_id, u.email, u.display_name, u.slug, u.status, u.bio, u.avatar, u.url, u.created_at,
        CASE WHEN u.password_hash IS NOT NULL AND u.password_hash != '' THEN 1 ELSE 0 END AS has_password,
        r.name AS role,
        (SELECT count(*) FROM content c WHERE c.author_id=u.id) AS post_count
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id=u.id
       LEFT JOIN roles r ON r.id=ur.role_id
       ORDER BY CASE r.name WHEN 'admin' THEN 0 WHEN 'author' THEN 1 ELSE 2 END, u.created_at, u.slug`,
    )
    .all()
    .map((row) => ({ ...row, has_password: !!row.has_password }));
}

export function getUserById(id) {
  return listAdminUsers().find((user) => user.id === id) || null;
}

function adminCountExcluding(db, excludeId) {
  return db
    .prepare(
      `SELECT count(*) AS c FROM users u
       JOIN user_roles ur ON ur.user_id=u.id
       JOIN roles r ON r.id=ur.role_id
       WHERE r.name='admin' AND u.status='active' AND u.id != ?`,
    )
    .get(excludeId).c;
}

function setUserRole(db, userId, role) {
  if (!["admin", "author", "subscriber"].includes(role)) throw new Error("角色不正確");
  const roleRow = db.prepare("SELECT id FROM roles WHERE name=?").get(role);
  if (!roleRow) throw new Error("角色不存在");
  db.prepare("DELETE FROM user_roles WHERE user_id=?").run(userId);
  db.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(userId, roleRow.id);
}

export function saveUser(actorId, input) {
  const db = getDb();
  const now = new Date().toISOString();
  const displayName = String(input.displayName || "").trim();
  if (!displayName) throw new Error("顯示名稱必填");
  const slug = slugify(input.slug || displayName);
  if (!slug) throw new Error("Slug 不正確");
  const emailRaw = String(input.email || "").trim().toLowerCase();
  if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) throw new Error("電郵格式不正確");
  const email = emailRaw || null;
  const role = ["admin", "author", "subscriber"].includes(input.role) ? input.role : "author";
  const status = input.status === "disabled" ? "disabled" : "active";
  const password = String(input.password || "");
  if (password && password.length < 8) throw new Error("密碼至少要 8 個字");
  if (password === "dev-admin-change-me" && process.env.NODE_ENV === "production") throw new Error("不可以設定預設密碼");

  if (input.id) {
    const existing = db.prepare("SELECT * FROM users WHERE id=?").get(input.id);
    if (!existing) throw new Error("找不到用戶");
    const slugClash = db.prepare("SELECT id FROM users WHERE lower(slug)=lower(?) AND id!=?").get(slug, input.id);
    if (slugClash) throw new Error("Slug 已被使用");
    if (email) {
      const emailClash = db.prepare("SELECT id FROM users WHERE email_norm=? AND id!=?").get(email, input.id);
      if (emailClash) throw new Error("電郵已被使用");
    }
    const currentRole = db
      .prepare("SELECT r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=? LIMIT 1")
      .get(input.id)?.name;
    if (currentRole === "admin" && (role !== "admin" || status !== "active") && adminCountExcluding(db, input.id) === 0) {
      throw new Error("至少要保留一個啟用中的管理員");
    }
    db.prepare(
      "UPDATE users SET display_name=?, slug=?, email=?, email_norm=?, bio=?, avatar=?, url=?, status=? WHERE id=?",
    ).run(
      displayName,
      slug,
      email,
      email,
      String(input.bio || ""),
      String(input.avatar || "") || null,
      String(input.url || ""),
      status,
      input.id,
    );
    setUserRole(db, input.id, role);
    if (password) {
      db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hashPassword(password), input.id);
      db.prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").run(now, input.id);
    }
    audit(actorId, "user.update", slug);
    return input.id;
  }

  if (!password) throw new Error("新用戶必須設定密碼");
  const slugClash = db.prepare("SELECT id FROM users WHERE lower(slug)=lower(?)").get(slug);
  if (slugClash) throw new Error("Slug 已被使用");
  if (email) {
    const emailClash = db.prepare("SELECT id FROM users WHERE email_norm=?").get(email);
    if (emailClash) throw new Error("電郵已被使用");
  }
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO users (id, legacy_id, email, email_norm, display_name, slug, password_hash, status, bio, avatar, url, created_at)
     VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    email,
    email,
    displayName,
    slug,
    hashPassword(password),
    status,
    String(input.bio || ""),
    String(input.avatar || "") || null,
    String(input.url || ""),
    now,
  );
  setUserRole(db, id, role);
  audit(actorId, "user.create", slug);
  return id;
}

export function deleteUser(actorId, id) {
  if (actorId === id) throw new Error("不能刪除自己的帳戶");
  const db = getDb();
  const existing = db.prepare("SELECT * FROM users WHERE id=?").get(id);
  if (!existing) throw new Error("找不到用戶");
  const currentRole = db
    .prepare("SELECT r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=? LIMIT 1")
    .get(id)?.name;
  if (currentRole === "admin" && adminCountExcluding(db, id) === 0) throw new Error("至少要保留一個啟用中的管理員");
  const member = db.prepare("SELECT count(*) AS c FROM memberships WHERE user_id=?").get(id).c;
  if (member) throw new Error("用戶有會籍記錄，請改為停用帳戶");
  db.prepare("UPDATE content SET author_id=NULL WHERE author_id=?").run(id);
  db.prepare("UPDATE comments SET user_id=NULL WHERE user_id=?").run(id);
  db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
  db.prepare("DELETE FROM reset_tokens WHERE user_id=?").run(id);
  db.prepare("DELETE FROM user_roles WHERE user_id=?").run(id);
  db.prepare("DELETE FROM users WHERE id=?").run(id);
  audit(actorId, "user.delete", existing.slug || id);
}

export function usesDefaultAdminPassword() {
  return !!login("admin", "dev-admin-change-me");
}

export function setUserPassword(userId, password) {
  const value = String(password || "");
  if (value.length < 8) throw new Error("密碼至少要 8 個字");
  if (value === "dev-admin-change-me") throw new Error("不可以繼續使用預設密碼");
  const db = getDb();
  const now = new Date().toISOString();
  const user = db.prepare("SELECT id, slug FROM users WHERE id=?").get(userId);
  if (!user) throw new Error("找不到用戶");
  db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hashPassword(value), userId);
  db.prepare("UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").run(now, userId);
  audit(userId, "user.password", user.slug || userId);
}

export function checkRateLimit(key, max, windowMs) {
  const db = getDb();
  const now = Date.now();
  const cutoff = new Date(now - windowMs).toISOString();
  db.prepare("DELETE FROM rate_limit_events WHERE created_at < ?").run(new Date(now - 24 * 60 * 60 * 1000).toISOString());
  const count = db.prepare("SELECT count(*) AS c FROM rate_limit_events WHERE bucket=? AND created_at > ?").get(key, cutoff).c;
  if (count >= max) return true;
  db.prepare("INSERT INTO rate_limit_events (bucket, created_at) VALUES (?, ?)").run(key, new Date(now).toISOString());
  return false;
}

export function listAudit(limit = 300) {
  const safeLimit = Math.min(Math.max(1, Number(limit) || 300), 1000);
  return getDb()
    .prepare(
      `SELECT a.id, a.action, a.target, a.created_at, u.display_name, u.slug
       FROM audit a LEFT JOIN users u ON u.id=a.user_id
       ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
    )
    .all(safeLimit)
    .map((row) => ({
      ...row,
      actor: row.display_name || row.slug || "system",
    }));
}

export function countRecentAudit(action, minutes = 15) {
  const since = new Date(Date.now() - minutes * 60 * 1000).toISOString();
  return getDb().prepare("SELECT count(*) AS c FROM audit WHERE action=? AND created_at > ?").get(action, since).c;
}

export function listAdminComments() {
  return getDb()
    .prepare(
      `SELECT cm.id, cm.body, cm.status, cm.created_at, cm.author_snapshot, c.public_path, c.title
       FROM comments cm JOIN content c ON c.id=cm.content_id
       ORDER BY cm.created_at DESC LIMIT 200`,
    )
    .all()
    .map((row) => ({
      ...row,
      title: decodeEntities(row.title),
      name: JSON.parse(row.author_snapshot || "{}").name || "訪客",
      body: stripTags(row.body),
    }));
}

export function setCommentStatus(id, status, actorId) {
  if (!["approved", "pending", "spam", "trash"].includes(status)) throw new Error("狀態不正確");
  getDb().prepare("UPDATE comments SET status=? WHERE id=?").run(status, id);
  audit(actorId, "comment.moderate", id);
}

export function addComment({ contentId, parentId, userId, name, email, body }) {
  const db = getDb();
  const post = db.prepare("SELECT id, comment_status, status FROM content WHERE id=?").get(contentId);
  if (!post || post.status !== "publish" || post.comment_status === "closed") throw new Error("這篇文章不接受留言");
  const clean = body.trim();
  if (clean.length < 1 || clean.length > 5000) throw new Error("留言長度不正確");
  const recent = db
    .prepare("SELECT id FROM comments WHERE content_id=? AND body=? AND created_at > ?")
    .get(contentId, clean, new Date(Date.now() - 2 * 60 * 1000).toISOString());
  if (recent) throw new Error("重複留言");
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO comments (id, legacy_id, content_id, parent_id, user_id, author_snapshot, body, status, created_at)
     VALUES (?, NULL, ?, ?, ?, ?, ?, 'pending', ?)`,
  ).run(
    id,
    contentId,
    parentId || null,
    userId,
    JSON.stringify({ name: name.trim(), email: email.trim().toLowerCase() }),
    clean,
    new Date().toISOString(),
  );
  return id;
}

export function addSubmission(kind, payload, dedupeKey) {
  const db = getDb();
  const existing = dedupeKey ? db.prepare("SELECT id, status FROM form_submissions WHERE dedupe_key=?").get(dedupeKey) : null;
  if (existing) return { id: existing.id, duplicate: true };
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO form_submissions (id, kind, payload, status, created_at, dedupe_key) VALUES (?, ?, ?, 'stored', ?, ?)")
    .run(id, kind, JSON.stringify(payload), new Date().toISOString(), dedupeKey);
  return { id, duplicate: false };
}

export function updateProfile(userId, displayName) {
  const name = displayName.trim();
  if (name.length < 1 || name.length > 80) throw new Error("名稱長度不正確");
  getDb().prepare("UPDATE users SET display_name=? WHERE id=?").run(name, userId);
}

export function membershipsFor(userId) {
  return getDb()
    .prepare(
      `SELECT m.id, m.status, m.starts_at, m.expires_at, m.provider_subscription_id, p.name AS plan
       FROM memberships m JOIN membership_plans p ON p.id=m.plan_id
       WHERE m.user_id=? ORDER BY m.starts_at DESC`,
    )
    .all(userId);
}

export function listPlans() {
  return getDb().prepare("SELECT id, name, rules, legacy_id FROM membership_plans ORDER BY name").all().map((row) => ({
    ...row,
    rules: JSON.parse(row.rules || "{}"),
  }));
}

export function savePlan(actorId, input) {
  const db = getDb();
  const rules = JSON.stringify({ price: input.price === "" || input.price == null ? null : Number(input.price), note: input.note || "" });
  if (input.id) {
    db.prepare("UPDATE membership_plans SET name=?, rules=? WHERE id=?").run(input.name.trim(), rules, input.id);
    audit(actorId, "plan.update", input.id);
    return input.id;
  }
  const id = crypto.randomUUID();
  db.prepare("INSERT INTO membership_plans (id, legacy_id, name, rules) VALUES (?, NULL, ?, ?)").run(id, input.name.trim(), rules);
  audit(actorId, "plan.create", id);
  return id;
}

export function getPlanById(id) {
  const row = getDb().prepare("SELECT id, name, rules FROM membership_plans WHERE id=?").get(id);
  if (!row) return null;
  return { ...row, rules: JSON.parse(row.rules || "{}") };
}

export function setMembershipProviderRef(membershipId, ref) {
  getDb().prepare("UPDATE memberships SET provider_subscription_id=? WHERE id=?").run(ref, membershipId);
}

export function checkoutMembership(userId, planId) {
  const db = getDb();
  const plan = db.prepare("SELECT id FROM membership_plans WHERE id=?").get(planId);
  if (!plan) throw new Error("沒有這個會籍");
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO memberships (id, user_id, plan_id, status, starts_at, expires_at, provider_subscription_id)
     VALUES (?, ?, ?, 'pending', ?, NULL, NULL)`,
  ).run(id, userId, planId, now);
  return id;
}

export function cancelMembership(userId, membershipId) {
  const info = getDb()
    .prepare("UPDATE memberships SET status='canceled' WHERE id=? AND user_id=? AND status!='canceled'")
    .run(membershipId, userId);
  if (!info.changes) throw new Error("找不到可取消的會籍");
}

export function recordPaymentEvent({ provider, eventId, subscriptionRef, status, payload }) {
  const db = getDb();
  const existing = db.prepare("SELECT id, status FROM payment_events WHERE provider=? AND event_id=?").get(provider, eventId);
  if (existing) return { id: existing.id, duplicate: true };
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO payment_events (id, provider, event_id, subscription_ref, status, payload, processed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, provider, eventId, subscriptionRef || null, status, JSON.stringify(payload || {}), new Date().toISOString());
  if (subscriptionRef && status) {
    db.prepare("UPDATE memberships SET status=? WHERE provider_subscription_id=?").run(status, subscriptionRef);
  }
  return { id, duplicate: false };
}

export function paymentEventsFor(userId) {
  return getDb()
    .prepare(
      `SELECT e.provider, e.event_id, e.status, e.processed_at, e.subscription_ref
       FROM payment_events e
       JOIN memberships m ON m.provider_subscription_id=e.subscription_ref
       WHERE m.user_id=? ORDER BY e.processed_at DESC`,
    )
    .all(userId);
}

export function migrationSummary() {
  return getDb().prepare("SELECT status, count(*) AS n FROM migration_items GROUP BY status ORDER BY status").all();
}

export function blockedItems() {
  return getDb()
    .prepare("SELECT source_type, source_id, status, error FROM migration_items WHERE status IN ('blocked','mapped') ORDER BY source_type, source_id")
    .all();
}

export function publishedPaths() {
  return getDb()
    .prepare("SELECT public_path, updated_at, type FROM content WHERE status='publish' ORDER BY public_path")
    .all();
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function selfCheck() {
  const db = getDb();
  const posts = db.prepare("SELECT count(*) AS c FROM content WHERE type='post'").get().c;
  assert(posts === 120, `expected 120 posts, got ${posts}`);
  assert(db.prepare("SELECT count(*) AS c FROM content WHERE type='page'").get().c === 24, "pages");
  const home = homePosts(1);
  assert(home.rows[0]?.title.includes("環保餐具"), home.rows[0]?.title || "empty home");
  assert(home.rows[5]?.title.includes("便條紙"), home.rows[5]?.title || "short home");
  const page2 = homePosts(2);
  assert(page2.rows[0]?.title.includes("雙屏"), page2.rows[0]?.title || "empty page 2");
  assert(sliderPosts()[0]?.title.includes("幾十年"), "slider");
  assert(getByPath("/幾十年黎，有咩淘汰極都仲有？/")?.type === "post", "chinese path");
  assert(db.prepare("SELECT count(*) AS c FROM content WHERE members_only=1").get().c === 24, "members");
  const health = db
    .prepare(
      `SELECT count(*) AS c FROM content c
       JOIN content_taxonomies ct ON ct.content_id=c.id
       JOIN taxonomies t ON t.id=ct.taxonomy_id
       WHERE t.slug='health' AND c.type='post'`,
    )
    .get().c;
  assert(health === 10, `health ${health}`);
  assert(popularPosts().length >= 1, "popular");
  assert(gallery().length === 7, "gallery");
  const levels = getByPath("/會員會籍戶口/會員會籍程度/");
  assert(levels?.metadata?.shortcode === "pmpro_levels", "levels shortcode");
  const adminRow = db
    .prepare(
      `SELECT u.id, r.name AS role FROM users u
       JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
       WHERE u.slug='admin' LIMIT 1`,
    )
    .get();
  assert(adminRow?.role === "admin", "admin user");
  const sampleHash = hashPassword("test-password-123");
  assert(verifyPassword("test-password-123", sampleHash), "password roundtrip");
  assert(!verifyPassword("wrong-password", sampleHash), "bad password");
  assert(login("admin", "wrong-password") == null, "bad login");
  db.exec("BEGIN");
  try {
    let threw = false;
    try {
      db.prepare("INSERT INTO url_mappings (id, source_path, target_path, action, status_code) VALUES (?, ?, ?, 'redirect', 301)").run(
        "bad",
        "/missing-target/",
        null,
      );
    } catch {
      threw = true;
    }
    assert(threw, "redirect requires target");
    db.prepare("INSERT INTO url_mappings (id, source_path, target_path, action, status_code) VALUES (?, ?, ?, 'redirect', 301)").run(
      "t1",
      "/loop-a/",
      "/loop-b/",
    );
    db.prepare("INSERT INTO url_mappings (id, source_path, target_path, action, status_code) VALUES (?, ?, ?, 'redirect', 301)").run(
      "t2",
      "/loop-b/",
      "/loop-a/",
    );
    assert(wouldLoop("/loop-c/", "/loop-a/"), "loop detection");
  } finally {
    db.exec("ROLLBACK");
  }
  console.log(`ok posts=${posts} home=${home.total} members=24`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    selfCheck();
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
}
