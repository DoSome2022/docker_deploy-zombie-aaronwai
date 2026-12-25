import crypto from "node:crypto";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { query, queryOne, execute, transaction, marks, isUniqueViolation } from "./pg.mjs";
import {
  decodeEntities,
  excerptText,
  loneShortcode,
  membersOnly,
  publicPathFromLink,
  readMinutes,
  slugify,
  stripTags,
  assetUrl,
} from "./html.mjs";
import { hashPassword, needsRehash, verifyPassword } from "./passwords.mjs";
import { putUpload, deleteUpload } from "./storage.mjs";
import { exportDir } from "./paths.mjs";
import path from "node:path";

export { hashPassword, needsRehash, verifyPassword };

const SCHEMA_SQL = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "schema.sql"), "utf8");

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

const CLOUD_ORDER = ["mac", "uncategorized", "health", "trading", "travel", "lifestyle", "technology", "video", "music"];

const CARD_SELECT = `SELECT c.*, u.display_name AS author_name, u.slug AS author_slug, u.avatar AS author_avatar, u.bio AS author_bio
  FROM content c LEFT JOIN users u ON u.id = c.author_id`;

// —— bootstrap ——

const LOCK_SCHEMA = [724001, 1];
const LOCK_RATE = [724002, 0];

function hashInt(value) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) & 0x7fffffff;
}

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(exportDir, name), "utf8"));
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function adminPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  if (process.env.NODE_ENV === "production") {
    throw new Error("ADMIN_PASSWORD is required to seed production");
  }
  return "dev-admin-change-me";
}

let readyPromise = null;

/** 每 process 一次：套 schema（advisory lock）→ 交易內 seed 檢查 + widget defaults。 */
function ready() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await ensureSchema();
      await transaction(async (tx) => {
        await tx.execute("SELECT pg_advisory_xact_lock($1, $2)", LOCK_SCHEMA);
        const current = await tx.one("SELECT value FROM settings WHERE key='seed_version'");
        const imported = await tx.one("SELECT value FROM settings WHERE key='import_version'");
        if (!current && !imported) await seedTx(tx);
        await ensureWidgetDefaultsTx(tx);
      });
    })().catch((error) => {
      readyPromise = null;
      throw error;
    });
  }
  return readyPromise;
}

export async function ensureSchema() {
  await transaction(async (tx) => {
    await tx.execute("SELECT pg_advisory_xact_lock($1, $2)", LOCK_SCHEMA);
    await tx.exec(SCHEMA_SQL);
  });
}

export async function pingDb() {
  await ready();
  await queryOne("SELECT 1 AS ok");
}

async function wipeTx(tx) {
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
    await tx.execute(`DELETE FROM ${table}`);
  }
}

export async function ensureWidgetDefaultsTx(tx) {
  for (const [key, value] of Object.entries(WIDGET_DEFAULTS)) {
    await tx.execute("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT DO NOTHING", [key, value]);
  }
  // One-time migration from the first widget draft (manual 6/4) to the live
  // WordPress behaviour (sticky posts + latest posts, 6 sidebar / 5 footer).
  const migrated = await tx.one("SELECT value FROM settings WHERE key='widget_layout_v2'");
  if (!migrated) {
    const set = "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value=excluded.value";
    await tx.execute(set, ["popular_mode", WIDGET_DEFAULTS.popular_mode]);
    await tx.execute(set, ["popular_count", WIDGET_DEFAULTS.popular_count]);
    await tx.execute(set, ["footer_popular_count", WIDGET_DEFAULTS.footer_popular_count]);
    await tx.execute(set, ["widget_layout_v2", "1"]);
  }
}

async function seedTx(tx) {
  // next build 的 prerender 不應碰 DB 內容（Docker image 建置時無 data/ 目錄）
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  // 沒有匯出快照的環境（Docker 容器掛載的已匯入 DB、或未附 data/export 的部署）跳過 seed
  if (!fs.existsSync(path.join(exportDir, "posts.json"))) {
    console.warn("[db] data/export/posts.json 不存在，跳過 seed（空資料庫）");
    return;
  }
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

  await wipeTx(tx);
  await ensureWidgetDefaultsTx(tx);
  const roleIds = { admin: crypto.randomUUID(), author: crypto.randomUUID(), subscriber: crypto.randomUUID() };
  for (const [name, id] of Object.entries(roleIds)) {
    await tx.execute("INSERT INTO roles (id, name) VALUES ($1, $2)", [id, name]);
  }

  const userByLegacy = new Map();
  for (const user of users) {
    const id = crypto.randomUUID();
    const isAdmin = String(user.id) === "1";
    const email = isAdmin ? process.env.ADMIN_EMAIL || "admin@aaronwai.local" : null;
    await tx.execute(
      `INSERT INTO users (id, legacy_id, user_login, email, email_norm, display_name, slug, password_hash, status, bio, avatar, url, created_at)
       VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, 'active', $8, $9, $10, $11)`,
      [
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
      ],
    );
    await tx.execute("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [id, isAdmin ? roleIds.admin : roleIds.author]);
    userByLegacy.set(String(user.id), id);
  }

  const taxByKey = new Map();
  for (const cat of categories) {
    const id = crypto.randomUUID();
    await tx.execute(
      "INSERT INTO taxonomies (id, legacy_id, kind, slug, name, description, color) VALUES ($1, $2, 'category', $3, $4, $5, $6)",
      [id, String(cat.id), cat.slug, cat.name, cat.description || "", COLORS[cat.id] || "#FF486A"],
    );
    taxByKey.set(`category:${cat.id}`, id);
  }
  for (const tag of tags) {
    const id = crypto.randomUUID();
    const slug = decodeURIComponent(tag.slug);
    await tx.execute(
      "INSERT INTO taxonomies (id, legacy_id, kind, slug, name, description, color) VALUES ($1, $2, 'tag', $3, $4, $5, '#FF486A')",
      [id, String(tag.id), slug, tag.name, tag.description || ""],
    );
    taxByKey.set(`tag:${tag.id}`, id);
  }

  const contentByLegacy = new Map();

  async function addContent(item, type) {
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
    await tx.execute(
      `INSERT INTO content (id, legacy_id, type, slug, public_path, title, body_html, excerpt, status, author_id,
        published_at, published_local, created_at, updated_at, comment_status, meta_title, meta_description,
        image_url, image_alt, image_caption, views, read_minutes, members_only, sticky, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'publish', $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)`,
      [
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
      ],
    );
    for (const term of item.categories || []) {
      const tax = taxByKey.get(`category:${term.id}`);
      if (tax) await tx.execute("INSERT INTO content_taxonomies (content_id, taxonomy_id) VALUES ($1, $2)", [id, tax]);
    }
    for (const term of item.tags || []) {
      const tax = taxByKey.get(`tag:${term.id}`);
      if (tax) await tx.execute("INSERT INTO content_taxonomies (content_id, taxonomy_id) VALUES ($1, $2)", [id, tax]);
    }
    if (item.image) {
      const mediaId = crypto.randomUUID();
      let original = item.image;
      try {
        original = new URL(item.image).pathname;
      } catch {
        /* keep absolute */
      }
      await tx.execute(
        `INSERT INTO media (id, legacy_id, original_path, storage_key, mime_type, bytes, hash, width, height, alt, caption, metadata)
         VALUES ($1, $2, $3, $4, $5, NULL, NULL, $6, $7, $8, $9, $10)`,
        [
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
        ],
      );
      const mediaRow = await tx.one("SELECT id FROM media WHERE original_path=$1", [original]);
      if (mediaRow) await tx.execute("INSERT INTO content_media (content_id, media_id, usage) VALUES ($1, $2, 'featured')", [id, mediaRow.id]);
    }
    await tx.execute(
      `INSERT INTO migration_items (id, source_type, source_id, target_id, batch_id, status, checksum, error)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        crypto.randomUUID(),
        type,
        String(item.id),
        id,
        batch,
        shortcode ? "blocked" : "implemented",
        sha256(`${item.title || ""}\n${body}`),
        shortcode ? `source shortcode [${shortcode}] was not expanded in the public export` : null,
      ],
    );
    contentByLegacy.set(`${type}:${item.id}`, id);
    if (type === "post") contentByLegacy.set(String(item.id), id);
  }

  for (const post of posts) await addContent(post, "post");
  for (const page of pages) await addContent(page, "page");

  const commentIds = new Map();
  for (const comment of comments) {
    const contentId = contentByLegacy.get(String(comment.post));
    if (!contentId) {
      await tx.execute(
        `INSERT INTO migration_items (id, source_type, source_id, target_id, batch_id, status, checksum, error)
         VALUES ($1, 'comment', $2, NULL, $3, 'blocked', NULL, $4)`,
        [crypto.randomUUID(), String(comment.id), batch, "parent post missing"],
      );
      continue;
    }
    const id = crypto.randomUUID();
    commentIds.set(String(comment.id), { id, parent: comment.parent });
    await tx.execute(
      `INSERT INTO comments (id, legacy_id, content_id, parent_id, user_id, author_snapshot, body, status, created_at)
       VALUES ($1, $2, $3, NULL, $4, $5, $6, 'approved', $7)`,
      [
        id,
        String(comment.id),
        contentId,
        comment.author ? userByLegacy.get(String(comment.author)) || null : null,
        JSON.stringify({ name: comment.author_name || "訪客" }),
        comment.content || "",
        comment.date_gmt ? `${comment.date_gmt.replace(" ", "T")}Z` : now,
      ],
    );
    await tx.execute(
      `INSERT INTO migration_items (id, source_type, source_id, target_id, batch_id, status, checksum, error)
       VALUES ($1, 'comment', $2, $3, $4, 'implemented', $5, NULL)`,
      [crypto.randomUUID(), String(comment.id), id, batch, sha256(comment.content || "")],
    );
  }
  for (const row of commentIds.values()) {
    if (!row.parent) continue;
    const parent = commentIds.get(String(row.parent));
    if (parent) await tx.execute("UPDATE comments SET parent_id=$1 WHERE id=$2", [parent.id, row.id]);
  }

  const putSetting = async (key, value) => {
    await tx.execute("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [key, value]);
  };
  await putSetting("popular_paths", JSON.stringify(home.popular.map((item) => item.path)));
  await putSetting("gallery", JSON.stringify(gallery));
  await putSetting("seed_version", version);
  await putSetting(
    "home_rule",
    JSON.stringify({
      slider: "latest 6 published posts excluding uncategorized and members-only",
      grid: "latest published posts excluding technology, uncategorized, trading, and members-only; 6 per page",
      evidence: "matched live / and /page/2/ on 2026-11-20",
    }),
  );
  const gapRows = [
    ["pmpro-levels", "blocked", "Paid Memberships Pro level catalog and prices were not in the public export. Checkout does not charge."],
    ["password-hash", "blocked", "Original password hashes were not in the public REST export. Local admin uses ADMIN_PASSWORD."],
    ["gtm", "blocked", "GTM Kit asset was present; container ID was not in the export, so no analytics tag is injected."],
    ["media-bytes", "mapped", "Uploads stay on the original URL and /wp-content/uploads/* redirects there. Bytes and hashes were not copied."],
  ];
  for (const [sourceId, status, error] of gapRows) {
    await tx.execute(
      `INSERT INTO migration_items (id, source_type, source_id, target_id, batch_id, status, checksum, error)
       VALUES ($1, 'gap', $2, NULL, $3, $4, NULL, $5)`,
      [crypto.randomUUID(), sourceId, batch, status, error],
    );
  }
}

// —— card assembly ——

function publicTerm(term) {
  return { name: decodeEntities(term.name), slug: term.slug, color: term.color || "#FF486A" };
}

async function cards(rows) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const idsMarks = marks(ids.length);
  const terms = await query(
    `SELECT ct.content_id, t.name, t.slug, t.color, t.kind FROM content_taxonomies ct
     JOIN taxonomies t ON t.id = ct.taxonomy_id WHERE ct.content_id IN (${idsMarks})`,
    ids,
  );
  const counts = await query(
    `SELECT content_id, count(*)::int AS n FROM comments WHERE status='approved' AND content_id IN (${idsMarks}) GROUP BY content_id`,
    ids,
  );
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

// —— queries ——

export async function sliderPosts() {
  await ready();
  const rows = await query(
    `${CARD_SELECT}
     WHERE c.type='post' AND c.status='publish' AND c.members_only=0
     AND NOT EXISTS (
       SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
       WHERE ct.content_id=c.id AND t.kind='category' AND t.slug='uncategorized'
     )
     ORDER BY c.published_local DESC NULLS LAST LIMIT 6`,
  );
  return cards(rows);
}

export async function homePosts(page) {
  await ready();
  const limit = 6;
  const offset = (Math.max(1, page) - 1) * limit;
  const where = `c.type='post' AND c.status='publish' AND c.members_only=0
    AND NOT EXISTS (
      SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
      WHERE ct.content_id=c.id AND t.kind='category' AND t.slug IN ('technology','uncategorized','trading')
    )`;
  const total = (await queryOne(`SELECT count(*)::int AS c FROM content c WHERE ${where}`)).c;
  const rows = await query(`${CARD_SELECT} WHERE ${where} ORDER BY c.published_local DESC NULLS LAST LIMIT $1 OFFSET $2`, [limit, offset]);
  return { rows: await cards(rows), total, pageSize: limit };
}

export async function latestPosts({ limit = 10, offset = 0, excludeUncategorized = false } = {}) {
  await ready();
  const extra = excludeUncategorized
    ? `AND NOT EXISTS (
        SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
        WHERE ct.content_id=c.id AND t.kind='category' AND t.slug='uncategorized'
      )`
    : "";
  const where = `c.type='post' AND c.status='publish' AND c.members_only=0 ${extra}`;
  const total = (await queryOne(`SELECT count(*)::int AS c FROM content c WHERE ${where}`)).c;
  const rows = await query(`${CARD_SELECT} WHERE ${where} ORDER BY c.published_local DESC NULLS LAST LIMIT $1 OFFSET $2`, [limit, offset]);
  return { rows: await cards(rows), total, pageSize: limit };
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

async function searchPosts(queryParams) {
  await ready();
  const page = Math.max(1, queryParams.page || 1);
  const pageSize = queryParams.pageSize || 10;
  const terms = String(queryParams.search || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const rows = await query(
    `${CARD_SELECT}
     WHERE c.status='publish'
     AND ((c.type='post' AND c.members_only=0) OR (c.type='page' AND c.public_path NOT LIKE '/會員會籍戶口/%'))
     ORDER BY c.published_local DESC NULLS LAST`,
  );
  const posts = await cards(rows);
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

export async function listPosts(queryParams) {
  if (queryParams.search != null) return searchPosts(queryParams);
  await ready();
  const page = Math.max(1, queryParams.page || 1);
  const pageSize = queryParams.pageSize || 10;
  // Live archive/search loops only show posts public visitors can access.
  const where = ["c.type='post'", "c.status='publish'", "c.members_only=0"];
  const params = [];
  if (queryParams.category) {
    where.push(`EXISTS (SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
      WHERE ct.content_id=c.id AND t.kind='category' AND t.slug=$${params.length + 1})`);
    params.push(queryParams.category);
  }
  if (queryParams.tag) {
    where.push(`EXISTS (SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
      WHERE ct.content_id=c.id AND t.kind='tag' AND t.slug=$${params.length + 1})`);
    params.push(queryParams.tag);
  }
  if (queryParams.author) {
    where.push(`u.slug=$${params.length + 1}`);
    params.push(queryParams.author);
  }
  if (queryParams.month) {
    where.push(`c.published_local LIKE $${params.length + 1}`);
    params.push(`${queryParams.month}%`);
  }
  const sqlWhere = where.join(" AND ");
  const total = (
    await queryOne(`SELECT count(*)::int AS c FROM content c LEFT JOIN users u ON u.id=c.author_id WHERE ${sqlWhere}`, params)
  ).c;
  const rows = await query(
    `${CARD_SELECT} WHERE ${sqlWhere} ORDER BY c.published_local DESC NULLS LAST LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  return { rows: await cards(rows), total, pageSize };
}

export async function stickyTimelinePosts(page = 1, pageSize = 12) {
  await ready();
  const safePage = Math.max(1, page);
  const stickyRows = await query(`${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.sticky=1 ORDER BY c.published_local DESC NULLS LAST`);
  const allRows = await query(`${CARD_SELECT} WHERE c.type='post' AND c.status='publish' ORDER BY c.published_local DESC NULLS LAST`);
  const rows = [...stickyRows, ...allRows];
  const slice = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  return { rows: await cards(slice), total: rows.length, pageSize };
}

export async function twoColumnPosts(page = 1) {
  await ready();
  const safePage = Math.max(1, page);
  const pageSize = 6;
  const stickyRows = await query(
    `${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.members_only=0 AND c.sticky=1 ORDER BY c.published_local DESC NULLS LAST`,
  );
  const allRows = await query(`${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.members_only=0 ORDER BY c.published_local DESC NULLS LAST`);
  const total = allRows.length;
  const slice = safePage === 1 ? [...stickyRows, ...allRows.slice(0, pageSize)] : allRows.slice((safePage - 1) * pageSize, safePage * pageSize);
  return { rows: await cards(slice), total, pageSize };
}

export async function minimalPosts(page = 1, pageSize = 10) {
  await ready();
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
  const total = (await queryOne(`SELECT count(*)::int AS c FROM content c WHERE ${where}`)).c;
  const rows = await query(`${CARD_SELECT} WHERE ${where} ORDER BY c.published_local DESC NULLS LAST LIMIT $1 OFFSET $2`, [
    pageSize,
    (safePage - 1) * pageSize,
  ]);
  return { rows: await cards(rows), total, pageSize };
}

export async function getByPath(pathname) {
  await ready();
  const row = await queryOne(`${CARD_SELECT} WHERE c.public_path=$1`, [pathname]);
  if (!row) return null;
  return (await cards([row]))[0];
}

export async function getById(id) {
  await ready();
  const row = await queryOne(`${CARD_SELECT} WHERE c.id=$1`, [id]);
  return row ? (await cards([row]))[0] : null;
}

export async function getMapping(pathname) {
  await ready();
  return queryOne("SELECT source_path, target_path, action, status_code FROM url_mappings WHERE source_path=$1", [pathname]);
}

async function wouldLoopTx(tx, source, target) {
  let current = target;
  const seen = new Set([source]);
  for (let i = 0; i < 8; i += 1) {
    if (!current || seen.has(current)) return true;
    seen.add(current);
    const row = await tx.one("SELECT target_path, action FROM url_mappings WHERE source_path=$1", [current]);
    if (!row || row.action !== "redirect") return false;
    current = row.target_path;
  }
  return true;
}

export async function wouldLoop(source, target) {
  await ready();
  return transaction(async (tx) => wouldLoopTx(tx, source, target), { rollback: true });
}

export async function listCategories() {
  await ready();
  const rows = await query(
    `SELECT t.id, t.legacy_id, t.slug, t.name, t.description, t.color,
      (SELECT count(*)::int FROM content_taxonomies ct JOIN content c ON c.id=ct.content_id
        WHERE ct.taxonomy_id=t.id AND c.type='post' AND c.status='publish') AS count
     FROM taxonomies t WHERE t.kind='category'`,
  );
  const order = (slug) => {
    const index = CLOUD_ORDER.indexOf(slug);
    return index === -1 ? 1000 : index;
  };
  return rows
    .map((row) => ({ ...row, name: decodeEntities(row.name), description: row.description || "" }))
    .sort((a, b) => order(a.slug) - order(b.slug));
}

export async function listTags() {
  await ready();
  const rows = await query(
    `SELECT t.id, t.slug, t.name, t.description, t.color,
      (SELECT count(*)::int FROM content_taxonomies ct JOIN content c ON c.id=ct.content_id
        WHERE ct.taxonomy_id=t.id AND c.status='publish') AS count
     FROM taxonomies t WHERE t.kind='tag' ORDER BY t.name`,
  );
  return rows.map((row) => ({ ...row, name: decodeEntities(row.name), description: row.description || "" }));
}

export async function listMonths() {
  await ready();
  return query(
    `SELECT substr(published_local, 1, 7) AS ym, count(*)::int AS count
     FROM content WHERE type='post' AND status='publish' AND published_local IS NOT NULL
     GROUP BY ym ORDER BY ym DESC`,
  );
}

export async function setting(key) {
  await ready();
  const row = await queryOne("SELECT value FROM settings WHERE key=$1", [key]);
  return row?.value ?? null;
}

async function putSettingTx(tx, key, value) {
  await tx.execute("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [key, value]);
}

function clampCount(value, fallback) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, 20);
}

export async function widgetSettings() {
  await ready();
  const get = (key) => queryOne("SELECT value FROM settings WHERE key=$1", [key]);
  let manualPaths = [];
  try {
    const row = await get("popular_paths");
    const parsed = JSON.parse(row?.value || "[]");
    manualPaths = (Array.isArray(parsed) ? parsed : []).map((item) => (typeof item === "string" ? item : item?.path)).filter(Boolean);
  } catch {
    manualPaths = [];
  }
  const modeRow = await get("popular_mode");
  const mode = modeRow?.value;
  return {
    mode: ["sticky", "views", "latest", "manual"].includes(mode) ? mode : "sticky",
    count: clampCount((await get("popular_count"))?.value, 6),
    footerCount: clampCount((await get("footer_popular_count"))?.value, 4),
    popularTitle: (await get("popular_title"))?.value || WIDGET_DEFAULTS.popular_title,
    tagcloudTitle: (await get("tagcloud_title"))?.value || WIDGET_DEFAULTS.tagcloud_title,
    manualPaths,
  };
}

async function normalizeManualPath(raw) {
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
    const row = await queryOne(
      "SELECT public_path FROM content WHERE type='post' AND (slug=$1 OR lower(slug)=lower($1) OR title=$1 OR public_path=$2) LIMIT 1",
      [value, `/${value}/`],
    );
    if (row) return row.public_path;
    value = `/${value}`;
  }
  if (!value.endsWith("/")) value = `${value}/`;
  return value;
}

export async function saveWidgetSettings(actorId, input) {
  await ready();
  const mode = ["sticky", "views", "latest", "manual"].includes(input.mode) ? input.mode : "sticky";
  const count = clampCount(input.count, 6);
  const footerCount = clampCount(input.footerCount, 4);
  const popularTitle = String(input.popularTitle || "").trim().slice(0, 60) || WIDGET_DEFAULTS.popular_title;
  const tagcloudTitle = String(input.tagcloudTitle || "").trim().slice(0, 60) || WIDGET_DEFAULTS.tagcloud_title;
  const seen = new Set();
  const paths = [];
  for (const raw of Array.isArray(input.manualPaths) ? input.manualPaths : []) {
    if (!String(raw || "").trim()) continue;
    const item = await normalizeManualPath(raw);
    if (item.includes("..")) throw new Error(`手動路徑不正確：${raw}`);
    if (seen.has(item)) continue;
    seen.add(item);
    paths.push(item);
  }
  await transaction(async (tx) => {
    await putSettingTx(tx, "popular_mode", mode);
    await putSettingTx(tx, "popular_count", String(count));
    await putSettingTx(tx, "footer_popular_count", String(footerCount));
    await putSettingTx(tx, "popular_title", popularTitle);
    await putSettingTx(tx, "tagcloud_title", tagcloudTitle);
    await putSettingTx(tx, "popular_paths", JSON.stringify(paths));
    await auditTx(tx, actorId, "widgets.update", mode);
  });
}

export async function popularPosts(limit) {
  await ready();
  const settings = await widgetSettings();
  const max = clampCount(limit, settings.count);
  if (settings.mode === "sticky") {
    const stickyRows = await query(
      `${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.sticky=1
       ORDER BY c.published_local DESC NULLS LAST LIMIT $1`,
      [max],
    );
    const rest = max - stickyRows.length;
    const latestRows =
      rest > 0
        ? await query(
            `${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.sticky=0
             ORDER BY c.published_local DESC NULLS LAST LIMIT $1`,
            [rest],
          )
        : [];
    return cards([...stickyRows, ...latestRows]);
  }
  if (settings.mode === "views") {
    const rows = await query(
      `${CARD_SELECT} WHERE c.type='post' AND c.status='publish'
       ORDER BY COALESCE(c.views, 0) DESC, c.published_local DESC NULLS LAST LIMIT $1`,
      [max],
    );
    return cards(rows);
  }
  if (settings.mode === "latest") {
    const rows = await query(`${CARD_SELECT} WHERE c.type='post' AND c.status='publish' ORDER BY c.published_local DESC NULLS LAST LIMIT $1`, [max]);
    return cards(rows);
  }
  const posts = [];
  for (const item of settings.manualPaths) {
    const post = await getByPath(item);
    if (post && post.type === "post" && post.status === "publish") posts.push(post);
  }
  return posts.slice(0, max);
}

export async function incrementViews(id) {
  await ready();
  await execute("UPDATE content SET views=COALESCE(views, 0)+1 WHERE id=$1 AND type='post'", [id]);
  const row = await queryOne("SELECT views FROM content WHERE id=$1", [id]);
  return row?.views ?? null;
}

export async function relatedPosts(content, limit = 3) {
  await ready();
  const rows = await query(
    `${CARD_SELECT}
     WHERE c.type='post' AND c.status='publish' AND c.id != $1
     AND EXISTS (
       SELECT 1 FROM content_taxonomies a
       JOIN content_taxonomies b ON a.taxonomy_id = b.taxonomy_id
       JOIN taxonomies t ON t.id = a.taxonomy_id AND t.kind='category'
       WHERE a.content_id = c.id AND b.content_id = $1
     )
     ORDER BY c.published_local DESC NULLS LAST LIMIT $2`,
    [content.id, limit],
  );
  return cards(rows);
}

export async function adjacentPosts(content) {
  await ready();
  const nextRow = await queryOne(
    `${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.published_local > $1
     ORDER BY c.published_local ASC LIMIT 1`,
    [content.publishedLocal],
  );
  const prevRow = await queryOne(
    `${CARD_SELECT} WHERE c.type='post' AND c.status='publish' AND c.published_local < $1
     ORDER BY c.published_local DESC NULLS LAST LIMIT 1`,
    [content.publishedLocal],
  );
  return {
    next: nextRow ? (await cards([nextRow]))[0] : null,
    prev: prevRow ? (await cards([prevRow]))[0] : null,
  };
}

const DEFAULT_SITE_SETTINGS = {
  siteTitle: WIDGET_DEFAULTS.site_title,
  siteDescription: WIDGET_DEFAULTS.site_description,
  homeMetaTitle: WIDGET_DEFAULTS.home_meta_title,
  homeMetaDescription: WIDGET_DEFAULTS.home_meta_description,
};

export async function siteSettings() {
  // build 期（Docker 建置無 DB）直接回預設
  if (process.env.NEXT_PHASE === "phase-production-build") return DEFAULT_SITE_SETTINGS;
  await ready();
  const keys = ["site_title", "site_description", "home_meta_title", "home_meta_description"];
  const rows = await query("SELECT key, value FROM settings WHERE key = ANY($1)", [keys]);
  const map = new Map(rows.map((row) => [row.key, row.value]));
  return {
    siteTitle: map.get("site_title") || "Aaron 世界",
    siteDescription: map.get("site_description") || "Aaron 世界",
    homeMetaTitle: map.get("home_meta_title") || "Home Posts Slider - Aaron 世界",
    homeMetaDescription: map.get("home_meta_description") || "",
  };
}

export async function saveSiteSettings(actorId, input) {
  await ready();
  const siteTitle = String(input.siteTitle || "").trim().slice(0, 120) || "Aaron 世界";
  const siteDescription = String(input.siteDescription || "").trim().slice(0, 300);
  const homeMetaTitle = String(input.homeMetaTitle || "").trim().slice(0, 160) || "Home Posts Slider - Aaron 世界";
  const homeMetaDescription = String(input.homeMetaDescription || "").trim().slice(0, 300);
  await transaction(async (tx) => {
    await putSettingTx(tx, "site_title", siteTitle);
    await putSettingTx(tx, "site_description", siteDescription);
    await putSettingTx(tx, "home_meta_title", homeMetaTitle);
    await putSettingTx(tx, "home_meta_description", homeMetaDescription);
    await auditTx(tx, actorId, "settings.update", "site");
  });
}

async function readMenuSetting(key, fallback) {
  try {
    const row = await queryOne("SELECT value FROM settings WHERE key=$1", [key]);
    const parsed = JSON.parse(row?.value || "null");
    if (Array.isArray(parsed) && parsed.length) return parsed;
  } catch {
    /* fall back to default menu */
  }
  return fallback;
}

export async function getNavMenu() {
  await ready();
  return readMenuSetting("nav_menu", DEFAULT_NAV);
}

export async function getFooterMenu() {
  await ready();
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

export async function saveMenus(actorId, input) {
  await ready();
  const nav = parseMenuText(input.navText);
  const footer = parseMenuText(input.footerText);
  await transaction(async (tx) => {
    await putSettingTx(tx, "nav_menu", JSON.stringify(nav));
    await putSettingTx(tx, "footer_menu", JSON.stringify(footer));
    await auditTx(tx, actorId, "menus.update", "nav+footer");
  });
}

export async function gallery() {
  await ready();
  const row = await queryOne("SELECT value FROM settings WHERE key='gallery'");
  return JSON.parse(row?.value || "[]");
}

export async function getAuthor(slug) {
  await ready();
  return queryOne("SELECT id, display_name, slug, bio, avatar, url FROM users WHERE slug=$1", [slug]);
}

export async function commentsFor(contentId) {
  await ready();
  const rows = await query(
    `SELECT id, parent_id, author_snapshot, body, created_at FROM comments
     WHERE content_id=$1 AND status='approved' ORDER BY created_at ASC`,
    [contentId],
  );
  return rows.map((row) => {
    const snap = JSON.parse(row.author_snapshot || "{}");
    return { id: row.id, parentId: row.parent_id, name: snap.name || "訪客", body: row.body, createdAt: row.created_at };
  });
}

// —— auth ——

export async function userByToken(token) {
  if (!token) return null;
  await ready();
  return queryOne(
    `SELECT u.id, u.email, u.display_name, u.slug, u.avatar, u.bio, r.name AS role
     FROM sessions s
     JOIN users u ON u.id=s.user_id
     LEFT JOIN user_roles ur ON ur.user_id=u.id
     LEFT JOIN roles r ON r.id=ur.role_id
     WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at > $2 AND u.status='active'
     ORDER BY CASE r.name WHEN 'admin' THEN 0 WHEN 'author' THEN 1 ELSE 2 END
     LIMIT 1`,
    [sha256(token), new Date().toISOString()],
  );
}

export async function login(identifier, password) {
  await ready();
  const key = String(identifier || "").trim().toLowerCase();
  const user = await queryOne(
    `SELECT u.*, r.name AS role FROM users u
     LEFT JOIN user_roles ur ON ur.user_id=u.id
     LEFT JOIN roles r ON r.id=ur.role_id
     WHERE u.email_norm=$1 OR lower(u.user_login)=$1 OR lower(u.slug)=$1 OR lower(u.display_name)=$1
     ORDER BY CASE r.name WHEN 'admin' THEN 0 ELSE 1 END LIMIT 1`,
    [key],
  );
  if (!user || user.status !== "active" || !verifyPassword(password, user.password_hash)) return null;
  // WP 匯入的舊 hash（phpass/$wp$/MD5）登入成功後漸進升級為 scrypt
  if (needsRehash(user.password_hash)) {
    await execute("UPDATE users SET password_hash=$1 WHERE id=$2", [hashPassword(password), user.id]);
  }
  return user;
}

export async function openSession(userId) {
  await ready();
  const token = crypto.randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  await execute("INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at) VALUES ($1, $2, $3, $4, NULL)", [
    crypto.randomUUID(),
    userId,
    sha256(token),
    expires,
  ]);
  return token;
}

export async function revokeToken(token) {
  if (!token) return;
  await ready();
  await execute("UPDATE sessions SET revoked_at=$1 WHERE token_hash=$2 AND revoked_at IS NULL", [new Date().toISOString(), sha256(token)]);
}

export async function requestReset(identifier) {
  await ready();
  const key = String(identifier || "").trim().toLowerCase();
  const user = await queryOne("SELECT id, email FROM users WHERE email_norm=$1 OR lower(user_login)=$1 OR lower(slug)=$1 OR lower(display_name)=$1", [key]);
  if (!user) return null;
  const token = crypto.randomBytes(24).toString("hex");
  const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  await execute("INSERT INTO reset_tokens (id, user_id, token_hash, expires_at, used_at) VALUES ($1, $2, $3, $4, NULL)", [
    crypto.randomUUID(),
    user.id,
    sha256(token),
    expires,
  ]);
  return { token, email: user.email || null };
}

export async function resetPassword(token, password) {
  await ready();
  const now = new Date().toISOString();
  return transaction(async (tx) => {
    const row = await tx.one("SELECT id, user_id FROM reset_tokens WHERE token_hash=$1 AND used_at IS NULL AND expires_at > $2", [
      sha256(token),
      now,
    ]);
    if (!row) return false;
    await tx.execute("UPDATE users SET password_hash=$1 WHERE id=$2", [hashPassword(password), row.user_id]);
    await tx.execute("UPDATE reset_tokens SET used_at=$1 WHERE id=$2", [now, row.id]);
    await tx.execute("UPDATE sessions SET revoked_at=$1 WHERE user_id=$2 AND revoked_at IS NULL", [now, row.user_id]);
    return true;
  });
}

// —— audit ——

async function auditTx(tx, userId, action, target) {
  await tx.execute("INSERT INTO audit (id, user_id, action, target, created_at) VALUES ($1, $2, $3, $4, $5)", [
    crypto.randomUUID(),
    userId,
    action,
    target || null,
    new Date().toISOString(),
  ]);
}

export async function audit(userId, action, target) {
  await ready();
  await execute("INSERT INTO audit (id, user_id, action, target, created_at) VALUES ($1, $2, $3, $4, $5)", [
    crypto.randomUUID(),
    userId,
    action,
    target || null,
    new Date().toISOString(),
  ]);
}

function assertPath(pathname) {
  if (!pathname.startsWith("/") || !pathname.endsWith("/") || pathname.includes("//") || pathname.includes("..")) {
    throw new Error("路徑必須以 / 開始和結束");
  }
}

// —— content ——

async function saveRevisionTx(tx, contentId, actorId, note) {
  const row = await tx.one("SELECT * FROM content WHERE id=$1", [contentId]);
  if (!row) return null;
  const terms = await tx.query("SELECT t.kind, t.slug FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id WHERE ct.content_id=$1", [contentId]);
  const categories = terms.filter((term) => term.kind === "category").map((term) => term.slug);
  const tags = terms.filter((term) => term.kind === "tag").map((term) => term.slug);
  const id = crypto.randomUUID();
  await tx.execute(
    `INSERT INTO content_revisions (
      id, content_id, title, body_html, excerpt, meta_title, meta_description,
      image_url, image_alt, image_caption, categories, tags, status, note, created_at, created_by
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [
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
    ],
  );
  const old = await tx.query("SELECT id FROM content_revisions WHERE content_id=$1 ORDER BY created_at DESC OFFSET 30", [contentId]);
  for (const item of old) await tx.execute("DELETE FROM content_revisions WHERE id=$1", [item.id]);
  return id;
}

export async function saveContent(input, actorId) {
  await ready();
  const now = new Date().toISOString();
  const slug = decodeURIComponent(input.slug || "").trim();
  const publicPath = input.publicPath;
  assertPath(publicPath);
  if (!input.title?.trim()) throw new Error("標題必填");
  if (!["post", "page"].includes(input.type)) throw new Error("類型不正確");
  if (!["publish", "draft", "future", "private", "trash"].includes(input.status)) throw new Error("狀態不正確");
  try {
    return await transaction(async (tx) => {
      const existing = input.id ? await tx.one("SELECT * FROM content WHERE id=$1", [input.id]) : null;
      if (existing && existing.public_path !== publicPath) {
        if (await wouldLoopTx(tx, existing.public_path, publicPath)) throw new Error("轉址會形成迴圈");
        const clash = await tx.one("SELECT id FROM content WHERE public_path=$1 AND id!=$2", [publicPath, existing.id]);
        if (clash) throw new Error("這個網址已經有內容");
        await tx.execute(
          `INSERT INTO url_mappings (id, source_path, target_path, action, status_code)
           VALUES ($1, $2, $3, 'redirect', 301)
           ON CONFLICT(source_path) DO UPDATE SET target_path=excluded.target_path, action='redirect', status_code=301`,
          [crypto.randomUUID(), existing.public_path, publicPath],
        );
      } else if (!existing) {
        const clash = await tx.one("SELECT id FROM content WHERE public_path=$1", [publicPath]);
        if (clash) throw new Error("這個網址已經有內容");
      }
      const id = existing?.id || crypto.randomUUID();
      const metadata = JSON.parse(existing?.metadata || "{}");
      metadata.shortcode = loneShortcode(input.body || "");
      const locked = input.membersOnly ? 1 : 0;
      const sticky = input.sticky ? 1 : 0;
      if (existing) {
        // Keep a baseline copy of the original only once; subsequent saves/restores
        // each add exactly one revision (the state being written).
        const hasRevisions = await tx.one("SELECT 1 FROM content_revisions WHERE content_id=$1 LIMIT 1", [id]);
        if (!hasRevisions && !input.skipBaseline) {
          await saveRevisionTx(tx, id, actorId, "initial");
        }
        await tx.execute(
          `UPDATE content SET type=$1, slug=$2, public_path=$3, title=$4, body_html=$5, excerpt=$6, status=$7,
            published_local=$8, published_at=$9, updated_at=$10, comment_status=$11, members_only=$12, sticky=$13, metadata=$14,
            meta_title=$15, meta_description=$16, image_url=$17, image_alt=$18, image_caption=$19, read_minutes=$20 WHERE id=$21`,
          [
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
          ],
        );
      } else {
        await tx.execute(
          `INSERT INTO content (
            id, legacy_id, type, slug, public_path, title, body_html, excerpt, status, author_id,
            published_at, published_local, created_at, updated_at, comment_status, meta_title, meta_description,
            image_url, image_alt, image_caption, views, read_minutes, members_only, sticky, metadata
          ) VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, NULL, $20, $21, $22, $23)`,
          [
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
          ],
        );
      }
      await tx.execute("DELETE FROM content_taxonomies WHERE content_id=$1", [id]);
      for (const slugName of input.categories || []) {
        const tax = await tx.one("SELECT id FROM taxonomies WHERE kind='category' AND slug=$1", [slugName]);
        if (tax) await tx.execute("INSERT INTO content_taxonomies (content_id, taxonomy_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, tax.id]);
      }
      for (const tagSlug of input.tags || []) {
        const tax = await tx.one("SELECT id FROM taxonomies WHERE kind='tag' AND slug=$1", [String(tagSlug)]);
        if (tax) await tx.execute("INSERT INTO content_taxonomies (content_id, taxonomy_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, tax.id]);
      }
      for (const rawName of input.newTags || []) {
        const name = String(rawName || "").trim();
        if (!name) continue;
        const tagSlug = slugify(name);
        if (!tagSlug) continue;
        // 競爭安全：唯一限制 + no-op upsert 取回既有 id
        const tax = await tx.one(
          `INSERT INTO taxonomies (id, legacy_id, kind, slug, name, description, color) VALUES ($1, NULL, 'tag', $2, $3, '', '#FF486A')
           ON CONFLICT (kind, slug) DO UPDATE SET slug = EXCLUDED.slug RETURNING id`,
          [crypto.randomUUID(), tagSlug, name],
        );
        await tx.execute("INSERT INTO content_taxonomies (content_id, taxonomy_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, tax.id]);
      }
      await saveRevisionTx(tx, id, actorId, input.note || (existing ? "save" : "create"));
      await auditTx(tx, actorId, existing ? "content.update" : "content.create", publicPath);
      return id;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new Error("這個網址已經有內容");
    throw error;
  }
}

export async function saveAutosave(input, actorId) {
  await ready();
  if (!input.id) return null;
  return transaction(async (tx) => {
    const existing = await tx.one("SELECT id FROM content WHERE id=$1", [input.id]);
    if (!existing) return null;
    const prev = await tx.one("SELECT id, title, body_html, excerpt FROM content_revisions WHERE content_id=$1 AND note='autosave'", [input.id]);
    const now = new Date().toISOString();
    if (prev && prev.title === String(input.title || "") && prev.body_html === String(input.body || "") && (prev.excerpt || "") === String(input.excerpt || "")) {
      return { created_at: now, unchanged: true };
    }
    await tx.execute("DELETE FROM content_revisions WHERE content_id=$1 AND note='autosave'", [input.id]);
    await tx.execute(
      `INSERT INTO content_revisions (
        id, content_id, title, body_html, excerpt, meta_title, meta_description,
        image_url, image_alt, image_caption, categories, tags, status, note, created_at, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'autosave', $14, $15)`,
      [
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
      ],
    );
    return { created_at: now };
  });
}

export async function listRevisions(contentId) {
  await ready();
  return query(
    `SELECT id, title, excerpt, status, note, created_at FROM content_revisions
     WHERE content_id=$1 ORDER BY created_at DESC LIMIT 50`,
    [contentId],
  );
}

export async function getRevision(id) {
  await ready();
  const row = await queryOne("SELECT * FROM content_revisions WHERE id=$1", [id]);
  if (!row) return null;
  return {
    ...row,
    categories: JSON.parse(row.categories || "[]"),
    tags: JSON.parse(row.tags || "[]"),
  };
}

export async function restoreRevision(actorId, revisionId) {
  const revision = await getRevision(revisionId);
  if (!revision) throw new Error("找不到修訂");
  await ready();
  const row = await queryOne("SELECT * FROM content WHERE id=$1", [revision.content_id]);
  if (!row) throw new Error("找不到文章");
  const terms = await query("SELECT t.kind, t.slug FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id WHERE ct.content_id=$1", [row.id]);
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
    await audit(actorId, "content.restore", row.public_path);
    return row.id;
  }
  const content = await getById(row.id);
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

export async function listAdminContent() {
  await ready();
  const rows = await query(
    `SELECT id, type, title, public_path, status, published_local, members_only FROM content
     ORDER BY updated_at DESC NULLS LAST LIMIT 200`,
  );
  return rows.map((row) => ({ ...row, title: decodeEntities(row.title) }));
}

// —— taxonomies ——

export async function saveTaxonomy(actorId, input) {
  await ready();
  const kind = input.kind === "tag" ? "tag" : "category";
  const name = String(input.name || "").trim();
  const slug = String(input.slug || "").trim();
  if (!name) throw new Error("名稱必填");
  if (!slug || /[/?#\\]/.test(slug) || slug.includes("..")) throw new Error("Slug 不正確");
  const description = String(input.description || "");
  const color = kind === "category" && /^#[0-9a-fA-F]{3,8}$/.test(String(input.color || "")) ? String(input.color) : "#FF486A";
  try {
    return await transaction(async (tx) => {
      if (input.id) {
        const existing = await tx.one("SELECT * FROM taxonomies WHERE id=$1", [input.id]);
        if (!existing) throw new Error("找不到項目");
        const clash = await tx.one("SELECT id FROM taxonomies WHERE kind=$1 AND slug=$2 AND id!=$3", [existing.kind, slug, input.id]);
        if (clash) throw new Error("Slug 已被使用");
        await tx.execute("UPDATE taxonomies SET slug=$1, name=$2, description=$3, color=$4 WHERE id=$5", [slug, name, description, color, input.id]);
        await auditTx(tx, actorId, "taxonomy.update", `${existing.kind}:${slug}`);
        return input.id;
      }
      const clash = await tx.one("SELECT id FROM taxonomies WHERE kind=$1 AND slug=$2", [kind, slug]);
      if (clash) throw new Error("Slug 已被使用");
      const id = crypto.randomUUID();
      await tx.execute("INSERT INTO taxonomies (id, legacy_id, kind, slug, name, description, color) VALUES ($1, NULL, $2, $3, $4, $5, $6)", [
        id,
        kind,
        slug,
        name,
        description,
        color,
      ]);
      await auditTx(tx, actorId, "taxonomy.create", `${kind}:${slug}`);
      return id;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new Error("Slug 已被使用");
    throw error;
  }
}

export async function deleteTaxonomy(actorId, id) {
  await ready();
  await transaction(async (tx) => {
    const row = await tx.one("SELECT * FROM taxonomies WHERE id=$1", [id]);
    if (!row) throw new Error("找不到項目");
    await tx.execute("DELETE FROM taxonomies WHERE id=$1", [id]);
    await auditTx(tx, actorId, "taxonomy.delete", `${row.kind}:${row.slug}`);
  });
}

// —— media ——

export async function listMedia() {
  await ready();
  const rows = await query(
    `SELECT m.*, (SELECT count(*)::int FROM content c WHERE c.image_url = m.original_path OR c.image_url = m.storage_key) AS uses
     FROM media m ORDER BY COALESCE(m.storage_key, m.original_path) DESC`,
  );
  return rows.map((row) => ({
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

export async function saveUploadedMedia(actorId, input) {
  await ready();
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
  await putUpload(storageKey, data, mime);
  const id = crypto.randomUUID();
  try {
    await transaction(async (tx) => {
      await tx.execute(
        `INSERT INTO media (id, legacy_id, original_path, storage_key, mime_type, bytes, hash, width, height, alt, caption, metadata)
         VALUES ($1, NULL, $2, $3, $4, $5, $6, NULL, NULL, $7, $8, $9)`,
        [
          id,
          originalPath,
          storageKey,
          mime,
          data.length,
          sha256(data),
          String(input.alt || ""),
          String(input.caption || ""),
          JSON.stringify({ uploadedAt: now.toISOString(), originalName: String(input.originalName || "").slice(0, 200), local: true }),
        ],
      );
      await auditTx(tx, actorId, "media.create", originalPath);
    });
  } catch (error) {
    await deleteUpload(storageKey).catch(() => {});
    throw error;
  }
  return id;
}

export async function updateMedia(actorId, id, input) {
  await ready();
  await transaction(async (tx) => {
    const row = await tx.one("SELECT id FROM media WHERE id=$1", [id]);
    if (!row) throw new Error("找不到媒體");
    await tx.execute("UPDATE media SET alt=$1, caption=$2 WHERE id=$3", [String(input.alt || ""), String(input.caption || ""), id]);
    await auditTx(tx, actorId, "media.update", id);
  });
}

export async function deleteMedia(actorId, id) {
  await ready();
  const row = await queryOne("SELECT * FROM media WHERE id=$1", [id]);
  if (!row) throw new Error("找不到媒體");
  await transaction(async (tx) => {
    await tx.execute("DELETE FROM content_media WHERE media_id=$1", [id]);
    await tx.execute("DELETE FROM media WHERE id=$1", [id]);
    await auditTx(tx, actorId, "media.delete", row.original_path || id);
  });
  if (row.storage_key && !row.storage_key.startsWith("http")) {
    await deleteUpload(row.storage_key).catch((error) => {
      console.error("[media] storage delete failed:", error?.message || String(error));
    });
  }
}

// —— users ——

export async function listAdminUsers() {
  await ready();
  const rows = await query(
    `SELECT u.id, u.legacy_id, u.email, u.display_name, u.slug, u.status, u.bio, u.avatar, u.url, u.created_at,
      CASE WHEN u.password_hash IS NOT NULL AND u.password_hash != '' THEN 1 ELSE 0 END AS has_password,
      r.name AS role,
      (SELECT count(*)::int FROM content c WHERE c.author_id=u.id) AS post_count
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id=u.id
     LEFT JOIN roles r ON r.id=ur.role_id
     ORDER BY CASE r.name WHEN 'admin' THEN 0 WHEN 'author' THEN 1 ELSE 2 END, u.created_at, u.slug`,
  );
  return rows.map((row) => ({ ...row, has_password: !!row.has_password }));
}

export async function getUserById(id) {
  const users = await listAdminUsers();
  return users.find((user) => user.id === id) || null;
}

async function adminCountExcludingTx(tx, excludeId) {
  const row = await tx.one(
    `SELECT count(*)::int AS c FROM users u
     JOIN user_roles ur ON ur.user_id=u.id
     JOIN roles r ON r.id=ur.role_id
     WHERE r.name='admin' AND u.status='active' AND u.id != $1`,
    [excludeId],
  );
  return row.c;
}

async function setUserRoleTx(tx, userId, role) {
  if (!["admin", "author", "subscriber"].includes(role)) throw new Error("角色不正確");
  const roleRow = await tx.one("SELECT id FROM roles WHERE name=$1", [role]);
  if (!roleRow) throw new Error("角色不存在");
  await tx.execute("DELETE FROM user_roles WHERE user_id=$1", [userId]);
  await tx.execute("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [userId, roleRow.id]);
}

export async function saveUser(actorId, input) {
  await ready();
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
  try {
    return await transaction(async (tx) => {
      if (input.id) {
        const existing = await tx.one("SELECT * FROM users WHERE id=$1", [input.id]);
        if (!existing) throw new Error("找不到用戶");
        const slugClash = await tx.one("SELECT id FROM users WHERE lower(slug)=lower($1) AND id!=$2", [slug, input.id]);
        if (slugClash) throw new Error("Slug 已被使用");
        if (email) {
          const emailClash = await tx.one("SELECT id FROM users WHERE email_norm=$1 AND id!=$2", [email, input.id]);
          if (emailClash) throw new Error("電郵已被使用");
        }
        const currentRole = await tx.one("SELECT r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 LIMIT 1", [input.id]);
        if (currentRole?.name === "admin" && (role !== "admin" || status !== "active")) {
          // 讀寫保護：鎖住該用戶的 admin 角色列避免並發降級
          const lockRows = await tx.query(
            `SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 AND r.name='admin' FOR UPDATE`,
            [input.id],
          );
          if (lockRows.length && (await adminCountExcludingTx(tx, input.id)) === 0) {
            throw new Error("至少要保留一個啟用中的管理員");
          }
        }
        await tx.execute("UPDATE users SET display_name=$1, slug=$2, email=$3, email_norm=$4, bio=$5, avatar=$6, url=$7, status=$8 WHERE id=$9", [
          displayName,
          slug,
          email,
          email,
          String(input.bio || ""),
          String(input.avatar || "") || null,
          String(input.url || ""),
          status,
          input.id,
        ]);
        await setUserRoleTx(tx, input.id, role);
        if (password) {
          await tx.execute("UPDATE users SET password_hash=$1 WHERE id=$2", [hashPassword(password), input.id]);
          await tx.execute("UPDATE sessions SET revoked_at=$1 WHERE user_id=$2 AND revoked_at IS NULL", [now, input.id]);
        }
        await auditTx(tx, actorId, "user.update", slug);
        return input.id;
      }

      if (!password) throw new Error("新用戶必須設定密碼");
      const slugClash = await tx.one("SELECT id FROM users WHERE lower(slug)=lower($1)", [slug]);
      if (slugClash) throw new Error("Slug 已被使用");
      if (email) {
        const emailClash = await tx.one("SELECT id FROM users WHERE email_norm=$1", [email]);
        if (emailClash) throw new Error("電郵已被使用");
      }
      const id = crypto.randomUUID();
      await tx.execute(
        `INSERT INTO users (id, legacy_id, email, email_norm, display_name, slug, password_hash, status, bio, avatar, url, created_at)
         VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [id, email, email, displayName, slug, hashPassword(password), status, String(input.bio || ""), String(input.avatar || "") || null, String(input.url || ""), now],
      );
      await setUserRoleTx(tx, id, role);
      await auditTx(tx, actorId, "user.create", slug);
      return id;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new Error("Slug 或電郵已被使用");
    throw error;
  }
}

export async function deleteUser(actorId, id) {
  if (actorId === id) throw new Error("不能刪除自己的帳戶");
  await ready();
  await transaction(async (tx) => {
    const existing = await tx.one("SELECT * FROM users WHERE id=$1", [id]);
    if (!existing) throw new Error("找不到用戶");
    const currentRole = await tx.one("SELECT r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 LIMIT 1", [id]);
    if (currentRole?.name === "admin" && (await adminCountExcludingTx(tx, id)) === 0) throw new Error("至少要保留一個啟用中的管理員");
    const member = (await tx.one("SELECT count(*)::int AS c FROM memberships WHERE user_id=$1", [id])).c;
    if (member) throw new Error("用戶有會籍記錄，請改為停用帳戶");
    await tx.execute("UPDATE content SET author_id=NULL WHERE author_id=$1", [id]);
    await tx.execute("UPDATE comments SET user_id=NULL WHERE user_id=$1", [id]);
    await tx.execute("DELETE FROM sessions WHERE user_id=$1", [id]);
    await tx.execute("DELETE FROM reset_tokens WHERE user_id=$1", [id]);
    await tx.execute("DELETE FROM user_roles WHERE user_id=$1", [id]);
    await tx.execute("DELETE FROM users WHERE id=$1", [id]);
    await auditTx(tx, actorId, "user.delete", existing.slug || id);
  });
}

export async function usesDefaultAdminPassword() {
  return !!(await login("admin", "dev-admin-change-me"));
}

export async function setUserPassword(userId, password) {
  const value = String(password || "");
  if (value.length < 8) throw new Error("密碼至少要 8 個字");
  if (value === "dev-admin-change-me") throw new Error("不可以繼續使用預設密碼");
  await ready();
  const now = new Date().toISOString();
  await transaction(async (tx) => {
    const user = await tx.one("SELECT id, slug FROM users WHERE id=$1", [userId]);
    if (!user) throw new Error("找不到用戶");
    await tx.execute("UPDATE users SET password_hash=$1 WHERE id=$2", [hashPassword(value), userId]);
    await tx.execute("UPDATE sessions SET revoked_at=$1 WHERE user_id=$2 AND revoked_at IS NULL", [now, userId]);
    await auditTx(tx, userId, "user.password", user.slug || userId);
  });
}

// —— rate limit / audit queries ——

export async function checkRateLimit(key, max, windowMs) {
  await ready();
  const now = Date.now();
  const cutoff = new Date(now - windowMs).toISOString();
  return transaction(async (tx) => {
    // bucket 級 advisory lock：跨 process 序列化 fallback 限流
    await tx.execute("SELECT pg_advisory_xact_lock($1, $2)", [LOCK_RATE[0], hashInt(key)]);
    await tx.execute("DELETE FROM rate_limit_events WHERE created_at < $1", [new Date(now - 24 * 60 * 60 * 1000).toISOString()]);
    const count = (await tx.one("SELECT count(*)::int AS c FROM rate_limit_events WHERE bucket=$1 AND created_at > $2", [key, cutoff])).c;
    if (count >= max) return true;
    await tx.execute("INSERT INTO rate_limit_events (bucket, created_at) VALUES ($1, $2)", [key, new Date(now).toISOString()]);
    return false;
  });
}

export async function listAudit(limit = 300) {
  await ready();
  const safeLimit = Math.min(Math.max(1, Number(limit) || 300), 1000);
  const rows = await query(
    `SELECT a.id, a.action, a.target, a.created_at, u.display_name, u.slug
     FROM audit a LEFT JOIN users u ON u.id=a.user_id
     ORDER BY a.created_at DESC, a.id DESC LIMIT $1`,
    [safeLimit],
  );
  return rows.map((row) => ({
    ...row,
    actor: row.display_name || row.slug || "system",
  }));
}

export async function countRecentAudit(action, minutes = 15) {
  await ready();
  const since = new Date(Date.now() - minutes * 60 * 1000).toISOString();
  const row = await queryOne("SELECT count(*)::int AS c FROM audit WHERE action=$1 AND created_at > $2", [action, since]);
  return row.c;
}

export async function listAdminComments() {
  await ready();
  const rows = await query(
    `SELECT cm.id, cm.body, cm.status, cm.created_at, cm.author_snapshot, c.public_path, c.title
     FROM comments cm JOIN content c ON c.id=cm.content_id
     ORDER BY cm.created_at DESC NULLS LAST LIMIT 200`,
  );
  return rows.map((row) => ({
    ...row,
    title: decodeEntities(row.title),
    name: JSON.parse(row.author_snapshot || "{}").name || "訪客",
    body: stripTags(row.body),
  }));
}

export async function setCommentStatus(id, status, actorId) {
  if (!["approved", "pending", "spam", "trash"].includes(status)) throw new Error("狀態不正確");
  await ready();
  await execute("UPDATE comments SET status=$1 WHERE id=$2", [status, id]);
  await audit(actorId, "comment.moderate", id);
}

export async function addComment({ contentId, parentId, userId, name, email, body }) {
  await ready();
  return transaction(async (tx) => {
    const post = await tx.one("SELECT id, comment_status, status FROM content WHERE id=$1", [contentId]);
    if (!post || post.status !== "publish" || post.comment_status === "closed") throw new Error("這篇文章不接受留言");
    const clean = body.trim();
    if (clean.length < 1 || clean.length > 5000) throw new Error("留言長度不正確");
    const recent = await tx.one("SELECT id FROM comments WHERE content_id=$1 AND body=$2 AND created_at > $3", [
      contentId,
      clean,
      new Date(Date.now() - 2 * 60 * 1000).toISOString(),
    ]);
    if (recent) throw new Error("重複留言");
    const id = crypto.randomUUID();
    await tx.execute(
      `INSERT INTO comments (id, legacy_id, content_id, parent_id, user_id, author_snapshot, body, status, created_at)
       VALUES ($1, NULL, $2, $3, $4, $5, $6, 'pending', $7)`,
      [id, contentId, parentId || null, userId, JSON.stringify({ name: name.trim(), email: email.trim().toLowerCase() }), clean, new Date().toISOString()],
    );
    return id;
  });
}

export async function addSubmission(kind, payload, dedupeKey) {
  await ready();
  return transaction(async (tx) => {
    const existing = dedupeKey ? await tx.one("SELECT id, status FROM form_submissions WHERE dedupe_key=$1", [dedupeKey]) : null;
    if (existing) return { id: existing.id, duplicate: true };
    const id = crypto.randomUUID();
    try {
      await tx.execute("INSERT INTO form_submissions (id, kind, payload, status, created_at, dedupe_key) VALUES ($1, $2, $3, 'stored', $4, $5)", [
        id,
        kind,
        JSON.stringify(payload),
        new Date().toISOString(),
        dedupeKey,
      ]);
    } catch (error) {
      if (isUniqueViolation(error)) {
        const row = await queryOne("SELECT id FROM form_submissions WHERE dedupe_key=$1", [dedupeKey]);
        if (row) return { id: row.id, duplicate: true };
      }
      throw error;
    }
    return { id, duplicate: false };
  });
}

export async function updateProfile(userId, displayName) {
  const name = displayName.trim();
  if (name.length < 1 || name.length > 80) throw new Error("名稱長度不正確");
  await ready();
  await execute("UPDATE users SET display_name=$1 WHERE id=$2", [name, userId]);
}

// —— memberships ——

export async function membershipsFor(userId) {
  await ready();
  return query(
    `SELECT m.id, m.status, m.starts_at, m.expires_at, m.provider_subscription_id, p.name AS plan
     FROM memberships m JOIN membership_plans p ON p.id=m.plan_id
     WHERE m.user_id=$1 ORDER BY m.starts_at DESC NULLS LAST`,
    [userId],
  );
}

export async function listPlans() {
  await ready();
  const rows = await query("SELECT id, name, rules, legacy_id FROM membership_plans ORDER BY name");
  return rows.map((row) => ({
    ...row,
    rules: JSON.parse(row.rules || "{}"),
  }));
}

export async function savePlan(actorId, input) {
  await ready();
  const rules = JSON.stringify({ price: input.price === "" || input.price == null ? null : Number(input.price), note: input.note || "" });
  return transaction(async (tx) => {
    if (input.id) {
      await tx.execute("UPDATE membership_plans SET name=$1, rules=$2 WHERE id=$3", [input.name.trim(), rules, input.id]);
      await auditTx(tx, actorId, "plan.update", input.id);
      return input.id;
    }
    const id = crypto.randomUUID();
    await tx.execute("INSERT INTO membership_plans (id, legacy_id, name, rules) VALUES ($1, NULL, $2, $3)", [id, input.name.trim(), rules]);
    await auditTx(tx, actorId, "plan.create", id);
    return id;
  });
}

export async function getPlanById(id) {
  await ready();
  const row = await queryOne("SELECT id, name, rules FROM membership_plans WHERE id=$1", [id]);
  if (!row) return null;
  return { ...row, rules: JSON.parse(row.rules || "{}") };
}

export async function hasActiveMembership(userId, requiredLevelIds = []) {
  if (!userId) return false;
  await ready();
  const now = new Date().toISOString();
  const rows = await query(
    `SELECT p.legacy_id, p.rules FROM memberships m
     JOIN membership_plans p ON p.id=m.plan_id
     WHERE m.user_id=$1 AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at > $2)`,
    [userId, now],
  );
  if (!rows.length) return false;
  if (requiredLevelIds && requiredLevelIds.length) {
    const legacyIds = new Set(requiredLevelIds.map(String));
    return rows.some((row) => legacyIds.has(String(row.legacy_id)));
  }
  // 未指定級別 → 任何付費方案（rules.price > 0）都可解鎖；匯入的 Free 級別不解鎖
  return rows.some((row) => {
    try {
      return Number(JSON.parse(row.rules || "{}").price) > 0;
    } catch {
      return false;
    }
  });
}

export async function setMembershipProviderRef(membershipId, ref) {
  await ready();
  await execute("UPDATE memberships SET provider_subscription_id=$1 WHERE id=$2", [ref, membershipId]);
}

export async function checkoutMembership(userId, planId) {
  await ready();
  return transaction(async (tx) => {
    const plan = await tx.one("SELECT id FROM membership_plans WHERE id=$1", [planId]);
    if (!plan) throw new Error("沒有這個會籍");
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await tx.execute(
      `INSERT INTO memberships (id, user_id, plan_id, status, starts_at, expires_at, provider_subscription_id)
       VALUES ($1, $2, $3, 'pending', $4, NULL, NULL)`,
      [id, userId, planId, now],
    );
    return id;
  });
}

export async function cancelMembership(userId, membershipId) {
  await ready();
  const count = await execute("UPDATE memberships SET status='canceled' WHERE id=$1 AND user_id=$2 AND status!='canceled'", [membershipId, userId]);
  if (!count) throw new Error("找不到可取消的會籍");
}

export async function recordPaymentEvent({ provider, eventId, subscriptionRef, status, payload }) {
  await ready();
  return transaction(async (tx) => {
    const inserted = await tx.one(
      `INSERT INTO payment_events (id, provider, event_id, subscription_ref, status, payload, processed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (provider, event_id) DO NOTHING RETURNING id`,
      [crypto.randomUUID(), provider, eventId, subscriptionRef || null, status, JSON.stringify(payload || {}), new Date().toISOString()],
    );
    if (!inserted) {
      const existing = await tx.one("SELECT id, status FROM payment_events WHERE provider=$1 AND event_id=$2", [provider, eventId]);
      return { id: existing.id, duplicate: true };
    }
    if (subscriptionRef && status) {
      await tx.execute("UPDATE memberships SET status=$1 WHERE provider_subscription_id=$2", [status, subscriptionRef]);
    }
    return { id: inserted.id, duplicate: false };
  });
}

export async function paymentEventsFor(userId) {
  await ready();
  return query(
    `SELECT e.provider, e.event_id, e.status, e.processed_at, e.subscription_ref
     FROM payment_events e
     JOIN memberships m ON m.provider_subscription_id=e.subscription_ref
     WHERE m.user_id=$1 ORDER BY e.processed_at DESC NULLS LAST`,
    [userId],
  );
}

export async function migrationSummary() {
  await ready();
  return query("SELECT status, count(*)::int AS n FROM migration_items GROUP BY status ORDER BY status");
}

export async function blockedItems() {
  await ready();
  return query("SELECT source_type, source_id, status, error FROM migration_items WHERE status IN ('blocked','mapped') ORDER BY source_type, source_id");
}

export async function publishedPaths() {
  await ready();
  return query("SELECT public_path, updated_at, type FROM content WHERE status='publish' ORDER BY public_path");
}

// —— raw-caller replacement helpers ——

export async function publishedPostChoices() {
  await ready();
  return query("SELECT title, public_path AS path FROM content WHERE type='post' AND status='publish' ORDER BY published_local DESC NULLS LAST");
}

export async function sitemapPages() {
  await ready();
  return query(
    `SELECT public_path AS path, updated_at AS "updatedAt", body_html AS "bodyHtml", image_url AS "imageUrl"
     FROM content WHERE type='page' AND status='publish' ORDER BY public_path`,
  );
}

export async function sitemapPosts() {
  await ready();
  const features = await queryOne(
    `SELECT updated_at AS "updatedAt", body_html AS "bodyHtml", image_url AS "imageUrl"
     FROM content WHERE type='page' AND status='publish' AND public_path='/features/'`,
  );
  const posts = await query(
    `SELECT public_path AS path, updated_at AS "updatedAt", body_html AS "bodyHtml", image_url AS "imageUrl"
     FROM content WHERE type='post' AND status='publish' ORDER BY published_local DESC NULLS LAST`,
  );
  return { features, posts };
}

export async function sitemapLastmods() {
  await ready();
  const rows = await query(
    `SELECT type, max(updated_at) AS d FROM content WHERE status='publish' AND type IN ('post','page') GROUP BY type`,
  );
  const map = new Map(rows.map((row) => [row.type, row.d]));
  return { post: map.get("post") ?? null, page: map.get("page") ?? null };
}

// —— self check ——

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function selfCheck() {
  const posts = (await queryOne("SELECT count(*)::int AS c FROM content WHERE type='post'")).c;
  const pages = (await queryOne("SELECT count(*)::int AS c FROM content WHERE type='page'")).c;
  const imported = !!(await queryOne("SELECT value FROM settings WHERE key='import_version'"));

  // 永遠不變的基本不變量
  assert(posts >= 120, `expected >=120 posts, got ${posts}`);
  assert(pages >= 24, `expected >=24 pages, got ${pages}`);

  if (!imported) {
    // 純 seed（export JSON）庫：保留精確斷言
    const home = await homePosts(1);
    assert(home.rows[0]?.title.includes("環保餐具"), home.rows[0]?.title || "empty home");
    assert(home.rows[5]?.title.includes("便條紙"), home.rows[5]?.title || "short home");
    const page2 = await homePosts(2);
    assert(page2.rows[0]?.title.includes("雙屏"), page2.rows[0]?.title || "empty page 2");
    assert((await sliderPosts())[0]?.title.includes("幾十年"), "slider");
    assert((await getByPath("/幾十年黎，有咩淘汰極都仲有？/"))?.type === "post", "chinese path");
    assert((await queryOne("SELECT count(*)::int AS c FROM content WHERE members_only=1")).c === 24, "members");
    assert((await gallery()).length === 7, "gallery");
    const levels = await getByPath("/會員會籍戶口/會員會籍程度/");
    assert(levels?.metadata?.shortcode === "pmpro_levels", "levels shortcode");
  } else {
    // 全量匯入（MySQL dump）庫：通用不變量
    const paths = await query("SELECT public_path FROM content");
    for (const row of paths) {
      assert(row.public_path.startsWith("/") && row.public_path.endsWith("/"), `bad path ${row.public_path}`);
    }
    assert((await homePosts(1)).rows.length > 0, "home posts");
    assert((await listPlans()).length >= 1, "plans");
    assert((await queryOne("SELECT count(*)::int AS c FROM migration_items WHERE status='implemented'")).c > 0, "migration items");
    const front = await getByPath("/");
    assert(front?.title, "front page");
  }

  // 密碼演算法 fixture（PHP/WordPress 產生的外部向量）
  assert(verifyPassword("correct horse battery staple", "$P$B90YCAa1pIZ0strS0ZpitbPOBN.ci./"), "phpass fixture");
  assert(verifyPassword("TestPass123!", "$wp$2y$12$Ii229VB4h/V7mpsbRWdwLuvSNXnSLVuEzIEIN.okhbucdUfWr89tC"), "$wp$ fixture");
  assert(verifyPassword("password123", "482c811da5d5b4bc6d497ffa98491e38"), "md5 fixture");
  const sampleHash = hashPassword("test-password-123");
  assert(verifyPassword("test-password-123", sampleHash), "password roundtrip");
  assert(!verifyPassword("wrong-password", sampleHash), "bad password");
  const adminRow = await queryOne(
    `SELECT u.id, r.name AS role FROM users u
     JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
     WHERE r.name='admin' AND u.status='active' LIMIT 1`,
  );
  assert(adminRow, "active admin user");

  // CHECK 違規：獨立交易（PG aborted-transaction 語意不可在同一交易內 catch 後繼續）
  let checkThrew = false;
  try {
    await transaction(async (tx) => {
      await tx.execute("INSERT INTO url_mappings (id, source_path, target_path, action, status_code) VALUES ($1, $2, NULL, 'redirect', 301)", [
        "bad",
        "/missing-target/",
      ]);
    });
  } catch (error) {
    checkThrew = error?.code === "23514";
  }
  assert(checkThrew, "redirect requires target");

  // loop 測試：rollback 交易
  await transaction(
    async (tx) => {
      await tx.execute("INSERT INTO url_mappings (id, source_path, target_path, action, status_code) VALUES ($1, $2, $3, 'redirect', 301)", [
        "t1",
        "/loop-a/",
        "/loop-b/",
      ]);
      await tx.execute("INSERT INTO url_mappings (id, source_path, target_path, action, status_code) VALUES ($1, $2, $3, 'redirect', 301)", [
        "t2",
        "/loop-b/",
        "/loop-a/",
      ]);
      assert(await wouldLoopTx(tx, "/loop-c/", "/loop-a/"), "loop detection");
    },
    { rollback: true },
  );

  console.log(`ok posts=${posts} pages=${pages} imported=${imported}`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  (async () => {
    try {
      await selfCheck();
      const { closePool } = await import("./pg.mjs");
      await closePool();
      process.exit(0);
    } catch (error) {
      console.error(error);
      process.exit(1);
    }
  })();
}
