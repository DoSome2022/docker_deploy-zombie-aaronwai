import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  decodeEntities,
  excerptText,
  loneShortcode,
  membersOnly,
  publicPathFromLink,
  readMinutes,
  stripTags,
} from "./html.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbPath = path.join(root, "data", "site.sqlite");
const exportDir = path.join(root, "data", "export");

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
  metadata TEXT,
  FOREIGN KEY (author_id) REFERENCES users(id)
);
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

function seed(db) {
  const posts = readJson("posts.json");
  const version = `wp-rest-${posts.length}-${fs.statSync(path.join(exportDir, "posts.json")).size}`;
  const current = db.prepare("SELECT value FROM settings WHERE key='seed_version'").get();
  if (current?.value === version) return;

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
      image_url, image_alt, image_caption, views, read_minutes, members_only, metadata
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'publish', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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

  const putSetting = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)");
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
    db.exec("BEGIN");
    try {
      seed(db);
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
      image: row.image_url,
      imageAlt: decodeEntities(row.image_alt || row.title),
      caption: decodeEntities(stripTags(row.image_caption || "")),
      publishedLocal: row.published_local,
      readMinutes: row.read_minutes,
      views: row.views,
      membersOnly: !!row.members_only,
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

export function listPosts(query) {
  const db = getDb();
  const page = Math.max(1, query.page || 1);
  const pageSize = query.pageSize || 10;
  const where = ["c.type='post'", "c.status='publish'"];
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
  let order = "c.published_local DESC";
  if (query.search != null) {
    const q = `%${query.search.replace(/[\\%_]/g, "")}%`;
    where.push("(c.title LIKE ? OR (c.members_only=0 AND (c.excerpt LIKE ? OR c.body_html LIKE ?)))");
    params.push(q, q, q);
    order = "CASE WHEN c.title LIKE ? THEN 0 ELSE 1 END, c.published_local DESC";
    params.push(q);
  }
  const sqlWhere = where.join(" AND ");
  const countParams = query.search != null ? params.slice(0, -1) : params;
  const total = db
    .prepare(`SELECT count(*) AS c FROM content c LEFT JOIN users u ON u.id=c.author_id WHERE ${sqlWhere}`)
    .get(...countParams).c;
  const rows = db
    .prepare(`${CARD_SELECT} WHERE ${sqlWhere} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize);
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
  return rows
    .map((row) => ({ ...row, name: decodeEntities(row.name), description: row.description || "" }))
    .sort((a, b) => CLOUD_ORDER.indexOf(a.slug) - CLOUD_ORDER.indexOf(b.slug));
}

export function listTags() {
  return getDb()
    .prepare(
      `SELECT t.slug, t.name, t.description,
        (SELECT count(*) FROM content_taxonomies ct JOIN content c ON c.id=ct.content_id
          WHERE ct.taxonomy_id=t.id AND c.status='publish') AS count
       FROM taxonomies t WHERE t.kind='tag' ORDER BY t.name`,
    )
    .all()
    .map((row) => ({ ...row, name: decodeEntities(row.name) }));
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

export function popularPosts() {
  const paths = JSON.parse(setting("popular_paths") || "[]");
  return paths.map((item) => getByPath(item)).filter(Boolean);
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
    .prepare("SELECT id FROM users WHERE email_norm=? OR lower(slug)=? OR lower(display_name)=?")
    .get(key, key, key);
  if (!user) return null;
  const token = crypto.randomBytes(24).toString("hex");
  const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  getDb()
    .prepare("INSERT INTO reset_tokens (id, user_id, token_hash, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)")
    .run(crypto.randomUUID(), user.id, sha256(token), expires);
  return token;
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
  if (existing) {
    db.prepare(
      `UPDATE content SET type=?, slug=?, public_path=?, title=?, body_html=?, excerpt=?, status=?,
        published_local=?, published_at=?, updated_at=?, comment_status=?, members_only=?, metadata=?,
        meta_title=?, meta_description=? WHERE id=?`,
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
      JSON.stringify(metadata),
      input.metaTitle || null,
      input.metaDescription || null,
      id,
    );
  } else {
    db.prepare(
      `INSERT INTO content (
        id, legacy_id, type, slug, public_path, title, body_html, excerpt, status, author_id,
        published_at, published_local, created_at, updated_at, comment_status, meta_title, meta_description,
        image_url, image_alt, image_caption, views, read_minutes, members_only, metadata
      ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', NULL, ?, ?, ?)`,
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
      readMinutes(input.body || ""),
      locked,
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
  audit(actorId, existing ? "content.update" : "content.create", publicPath);
  return id;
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
  assert(popularPosts().length === 6, "popular");
  assert(gallery().length === 7, "gallery");
  const levels = getByPath("/會員會籍戶口/會員會籍程度/");
  assert(levels?.metadata?.shortcode === "pmpro_levels", "levels shortcode");
  const admin = login("admin", process.env.ADMIN_PASSWORD || "dev-admin-change-me");
  assert(admin?.role === "admin", "admin login");
  assert(login("admin", "wrong-password") == null, "bad password");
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
