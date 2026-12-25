// 一次性全量匯入：Duplicator 備份還原的 MySQL（wpyc_ 表）→ aaronwai PostgreSQL。
// 安全規則：只在「空資料庫」執行；不提供 --force。失敗會 rollback 整筆交易，可重置 pg_data 重跑。
// 用法：npm run import:wordpress
// 環境變數：MYSQL_URL（預設 mysql://root:awimport@127.0.0.1:3307/wordpress）、
//           WP_TABLE_PREFIX（預設 wpyc_）、DATABASE_URL（目標 PG）。
// OSS 五個環境變數設定時，附件會先上傳 OSS（交易外、key 冪等）再寫 DB。

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import mysql from "mysql2/promise";
import { transaction, closePool } from "../lib/pg.mjs";
import { ensureSchema, ensureWidgetDefaultsTx } from "../lib/db.mjs";
import { uploadsDir } from "../lib/paths.mjs";
import { uploadExistingFile } from "../lib/storage.mjs";
import { ossConfigured } from "../lib/oss.mjs";
import { decodeEntities, membersOnly, readMinutes, slugify, stripTags } from "../lib/html.mjs";
import {
  buildPagePath,
  decodeWpSlug,
  parseAttachmentMeta,
  parseStickyPostIds,
  parseWpCapabilities,
  postPathFromStructure,
  wpLocal,
  wpToIso,
} from "./lib/wp-values.mjs";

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

const LOCK_SCHEMA = [724001, 1];
const HASH_MAX_BYTES = 200 * 1024 * 1024;

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function fileInfo(rel) {
  const local = path.resolve(uploadsDir, rel);
  try {
    const stat = fs.statSync(local);
    if (!stat.isFile()) return { bytes: null, hash: null };
    let hash = null;
    if (stat.size <= HASH_MAX_BYTES) {
      hash = sha256(fs.readFileSync(local));
    }
    return { bytes: stat.size, hash };
  } catch {
    return { bytes: null, hash: null };
  }
}

function mimeFor(file) {
  const ext = file.split(".").pop()?.toLowerCase() || "";
  const TYPES = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
    avif: "image/avif", svg: "image/svg+xml", ico: "image/x-icon", pdf: "application/pdf",
    mp4: "video/mp4", m4v: "video/x-m4v", webm: "video/webm", mov: "video/quicktime",
    mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg",
  };
  return TYPES[ext] || "application/octet-stream";
}

export async function importWordPress(opts = {}) {
  const mysqlUrl = opts.mysqlUrl || process.env.MYSQL_URL || "mysql://root:awimport@127.0.0.1:3307/wordpress";
  const prefix = opts.prefix || process.env.WP_TABLE_PREFIX || "wpyc_";
  if (!/^[A-Za-z0-9_]+$/.test(prefix)) throw new Error("WP_TABLE_PREFIX 格式不合法");

  console.log("[import] 套用 PostgreSQL schema…");
  await ensureSchema();

  console.log(`[import] 連線 MySQL: ${mysqlUrl.replace(/:[^:@/]+@/, ":***@")}`);
  const conn = await mysql.createConnection({
    uri: mysqlUrl,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    charset: "utf8mb4",
  });

  const batch = `wp-mysql-${Date.now()}`;
  try {
    const summary = await runImport(conn, prefix, batch);
    await conn.end();
    await closePool();
    return summary;
  } catch (error) {
    await conn.end().catch(() => {});
    await closePool().catch(() => {});
    throw error;
  }
}

async function runImport(conn, prefix, batch) {
  const t = (name) => `${prefix}${name}`;
  const all = async (sql) => (await conn.query(sql))[0];

  console.log("[import] 讀取 MySQL 資料…");
  const [usersRaw, usermeta, aioseo, posts, postmeta, terms, termTax, termRel, comments, options, pmproLevels, pmproMembers, pmproPages, pmproCats] = await Promise.all([
    all(`SELECT * FROM ${t("users")}`),
    all(`SELECT user_id, meta_key, meta_value FROM ${t("usermeta")} WHERE meta_key IN ('description','wp_user_avatar','${prefix}capabilities','wp_capabilities','nickname')`),
    all(`SELECT post_id, title, description FROM ${t("aioseo_posts")}`),
    all(`SELECT * FROM ${t("posts")}`),
    all(`SELECT post_id, meta_key, meta_value FROM ${t("postmeta")} WHERE meta_key IN ('_thumbnail_id','_aioseo_title','_aioseo_description','_wp_attached_file','_wp_attachment_metadata','_wp_attachment_image_alt','_wp_page_template','views','post_views_count')`),
    all(`SELECT * FROM ${t("terms")}`),
    all(`SELECT term_taxonomy_id, term_id, taxonomy, description FROM ${t("term_taxonomy")} WHERE taxonomy IN ('category','post_tag')`),
    all(`SELECT object_id, term_taxonomy_id FROM ${t("term_relationships")}`),
    all(`SELECT * FROM ${t("comments")}`),
    all(`SELECT option_name, option_value FROM ${t("options")} WHERE option_name IN ('blogname','blogdescription','aioseo_options','sticky_posts','permalink_structure','show_on_front','page_on_front','page_for_posts','gmt_offset','pmpro_currency','pmpro_account_page_id','pmpro_levels_page_id','pmpro_billing_page_id','pmpro_checkout_page_id','pmpro_confirmation_page_id','pmpro_cancel_page_id')`),
    all(`SELECT * FROM ${t("pmpro_membership_levels")}`),
    all(`SELECT * FROM ${t("pmpro_memberships_users")}`),
    all(`SELECT * FROM ${t("pmpro_memberships_pages")}`),
    all(`SELECT * FROM ${t("pmpro_memberships_categories")}`),
  ]);

  const opt = {};
  for (const row of options) opt[row.option_name] = row.option_value;
  const gmtOffset = Number(opt.gmt_offset) || 0;

  // mysql2 的 bigint 會以字串回傳 — 統一正規化所有 ID 為字串
  const norm = (v) => (v == null ? null : String(v));
  for (const u of usersRaw) u.ID = norm(u.ID);
  for (const m of usermeta) m.user_id = norm(m.user_id);
  for (const a of aioseo) a.post_id = norm(a.post_id);
  for (const m of postmeta) m.post_id = norm(m.post_id);
  for (const r of termRel) {
    r.object_id = norm(r.object_id);
    r.term_taxonomy_id = norm(r.term_taxonomy_id);
  }
  for (const c of comments) {
    c.comment_ID = norm(c.comment_ID);
    c.comment_post_ID = norm(c.comment_post_ID);
    c.comment_parent = norm(c.comment_parent);
    c.comment_user_id = norm(c.comment_user_id);
  }
  for (const l of pmproLevels) l.id = norm(l.id);
  for (const m of pmproMembers) {
    m.user_id = norm(m.user_id);
    m.membership_id = norm(m.membership_id);
  }
  for (const p of pmproPages) {
    p.page_id = norm(p.page_id);
    p.membership_id = norm(p.membership_id);
  }
  for (const c of pmproCats) {
    c.category_id = norm(c.category_id);
    c.membership_id = norm(c.membership_id);
  }

  const postmetaByPost = new Map();
  for (const row of postmeta) {
    const list = postmetaByPost.get(row.post_id) || [];
    list.push(row);
    postmetaByPost.set(row.post_id, list);
  }
  const metaOf = (postId, key) => (postmetaByPost.get(postId) || []).find((m) => m.meta_key === key)?.meta_value;

  const aioseoByPost = new Map(aioseo.map((row) => [row.post_id, row]));

  const postsAll = posts.filter((p) => ["post", "page", "revision", "attachment"].includes(p.post_type));
  for (const p of postsAll) {
    p.ID = norm(p.ID);
    p.post_parent = norm(p.post_parent);
    p.post_author = norm(p.post_author);
  }
  const postRows = postsAll.filter((p) => p.post_type === "post");
  const pageRows = postsAll.filter((p) => p.post_type === "page");
  const revisionRows = postsAll.filter((p) => p.post_type === "revision");
  const attachmentRows = postsAll.filter((p) => p.post_type === "attachment");

  const termMap = new Map(terms.map((row) => [String(row.term_id), row]));
  const taxByTtId = new Map(termTax.map((row) => [String(row.term_taxonomy_id), row]));

  const stickyIds = new Set(parseStickyPostIds(opt.sticky_posts).map(String));

  const accountPageIds = new Set(
    [
      "pmpro_account_page_id",
      "pmpro_levels_page_id",
      "pmpro_billing_page_id",
      "pmpro_checkout_page_id",
      "pmpro_confirmation_page_id",
      "pmpro_cancel_page_id",
    ]
      .map((key) => norm(opt[key]))
      .filter((n) => n && n !== "0"),
  );

  const levelsByPageId = new Map();
  for (const row of pmproPages) {
    const list = levelsByPageId.get(row.page_id) || [];
    list.push(row.membership_id);
    levelsByPageId.set(row.page_id, list);
  }
  const levelsByCategoryId = new Map();
  for (const row of pmproCats) {
    const list = levelsByCategoryId.get(row.category_id) || [];
    list.push(row.membership_id);
    levelsByCategoryId.set(row.category_id, list);
  }

  const permalink = opt.permalink_structure || "";
  const pageOnFront = norm(opt.page_on_front) || null;
  const pageForPosts = norm(opt.page_for_posts) || null;
  const collisions = new Map();

  const pagePathById = new Map();
  const parentChain = new Map(pageRows.map((p) => [p.ID, null]));
  for (const page of pageRows) parentChain.set(page.ID, pageRows.find((x) => x.ID === page.post_parent) || null);
  function depth(page) {
    let d = 0;
    let cur = page;
    while (cur && parentChain.get(cur.ID)) {
      d++;
      cur = parentChain.get(cur.ID);
    }
    return d;
  }
  const orderedPages = [...pageRows].sort((a, b) => depth(a) - depth(b));
  for (const page of orderedPages) {
    if (page.ID === pageOnFront) continue;
    if (page.ID === pageForPosts) continue;
    pagePathById.set(page.ID, buildPagePath(page, parentChain, collisions));
  }
  if (pageOnFront) pagePathById.set(pageOnFront, "/");
  if (pageForPosts) pagePathById.set(pageForPosts, buildPagePath(pageRows.find((p) => p.ID === pageForPosts) || { ID: pageForPosts, post_name: "blog", post_parent: 0 }, parentChain, collisions));

  const postPathById = new Map();
  for (const post of postRows) {
    let p = postPathFromStructure(post, permalink);
    if (!p) {
      try {
        p = new URL(post.guid || "").pathname;
        if (!p.endsWith("/")) p = `${p}/`;
      } catch {
        p = `/${decodeWpSlug(post.post_name || "") || `draft-${post.ID}`}/`;
      }
    }
    if (collisions.has(p)) p = `/${(decodeWpSlug(post.post_name) || `post-${post.ID}`)}-${post.ID}/`;
    collisions.set(p, post.ID);
    postPathById.set(post.ID, p);
  }

  const attachmentByPostId = new Map();
  for (const att of attachmentRows) {
    const file = metaOf(att.ID, "_wp_attached_file");
    if (!file) continue;
    const rel = String(file).replace(/^\/+/, "");
    const info = fileInfo(rel);
    const parsed = parseAttachmentMeta(metaOf(att.ID, "_wp_attachment_metadata"));
    attachmentByPostId.set(att.ID, {
      rel,
      legacyId: String(att.ID),
      originalPath: `/wp-content/uploads/${rel}`,
      storageKey: rel,
      mimeType: att.post_mime_type || "application/octet-stream",
      bytes: info.bytes,
      hash: info.hash,
      width: parsed.width || null,
      height: parsed.height || null,
      alt: metaOf(att.ID, "_wp_attachment_image_alt") || "",
      caption: att.post_excerpt || "",
      metadata: { originalUrl: att.guid || "", file: parsed.file || rel, sizes: parsed.sizes || [] },
    });
  }

  // OSS 設定時：交易外先上傳附件（key 冪等；失敗即中止，不做任何 DB 寫入）
  if (ossConfigured()) {
    console.log(`[import] 上傳 ${attachmentByPostId.size} 個附件到 OSS…`);
    const entries = [...attachmentByPostId.values()];
    let done = 0;
    const CONCURRENCY = 4;
    for (let i = 0; i < entries.length; i += CONCURRENCY) {
      await Promise.all(
        entries.slice(i, i + CONCURRENCY).map(async (att) => {
          await uploadExistingFile(att.rel, att.mimeType);
          done += 1;
          if (done % 50 === 0) console.log(`[import] OSS 上傳進度 ${done}/${entries.length}`);
        }),
      );
    }
    console.log(`[import] OSS 上傳完成（${entries.length}）`);
  }

  // —— 單一交易寫入 ——
  console.log("[import] 寫入 PostgreSQL（單一交易）…");
  const summary = await transaction(async (tx) => {
    await tx.execute("SELECT pg_advisory_xact_lock($1, $2)", LOCK_SCHEMA);

    const existing = await tx.one("SELECT count(*)::int AS c FROM content");
    const marker = await tx.one("SELECT value FROM settings WHERE key='import_version'");
    if (Number(existing.c) > 0 || marker) {
      throw new Error("資料庫非空或已匯入過。若要重匯：停止 app → 移除 pg_data volume 重開 postgres → 重跑。");
    }

    await ensureWidgetDefaultsTx(tx);
    const roleIds = { admin: crypto.randomUUID(), author: crypto.randomUUID(), subscriber: crypto.randomUUID() };
    for (const [name, id] of Object.entries(roleIds)) {
      await tx.execute("INSERT INTO roles (id, name) VALUES ($1, $2)", [id, name]);
    }

    const userByLegacy = new Map();
    const usedEmails = new Set();
    const usedSlugs = new Set();
    for (const u of usersRaw) {
      const id = crypto.randomUUID();
      let email = u.user_email || null;
      let emailNorm = email ? email.toLowerCase() : null;
      if (emailNorm && usedEmails.has(emailNorm)) emailNorm = null;
      if (emailNorm) usedEmails.add(emailNorm);
      let slug = decodeWpSlug(u.user_nicename || "") || slugify(u.display_name || "") || `user-${u.ID}`;
      if (usedSlugs.has(slug)) slug = `${slug}-${u.ID}`;
      usedSlugs.add(slug);
      const capRow = (usermeta || []).find((m) => m.user_id === u.ID && /capabilities$/.test(m.meta_key));
      const wpRole = capRow ? parseWpCapabilities(capRow.meta_value) : null;
      let roleName = "subscriber";
      if (wpRole === "administrator") roleName = "admin";
      else if (["editor", "author", "contributor"].includes(wpRole)) roleName = "author";
      const role = roleIds[roleName];
      const bioRow = (usermeta || []).find((m) => m.user_id === u.ID && m.meta_key === "description");
      const avatarRow = (usermeta || []).find((m) => m.user_id === u.ID && m.meta_key === "wp_user_avatar");
      await tx.execute(
        `INSERT INTO users (id, legacy_id, user_login, email, email_norm, display_name, slug, password_hash, status, bio, avatar, url, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', $9, $10, $11, $12)`,
        [
          id,
          String(u.ID),
          u.user_login || null,
          email,
          emailNorm,
          u.display_name || u.user_login || "",
          slug,
          u.user_pass || null,
          bioRow?.meta_value || "",
          avatarRow?.meta_value || null,
          u.user_url || "",
          wpToIso(u.user_registered) || new Date().toISOString(),
        ],
      );
      await tx.execute("INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)", [id, role]);
      userByLegacy.set(String(u.ID), id);
    }

    const taxByTt = new Map();
    for (const tt of termTax) {
      const term = termMap.get(String(tt.term_id));
      if (!term) continue;
      const id = crypto.randomUUID();
      const kind = tt.taxonomy === "post_tag" ? "tag" : "category";
      const color = kind === "category" ? COLORS[String(term.term_id)] || "#FF486A" : "#FF486A";
      await tx.execute("INSERT INTO taxonomies (id, legacy_id, kind, slug, name, description, color) VALUES ($1, $2, $3, $4, $5, $6, $7)", [
        id,
        String(term.term_id),
        kind,
        decodeWpSlug(term.slug),
        term.name || "",
        tt.description || "",
        color,
      ]);
      taxByTt.set(String(tt.term_taxonomy_id), id);
    }

    const insertMigration = async (sourceType, sourceId, targetId, status, checksum, error) => {
      await tx.execute(
        `INSERT INTO migration_items (id, source_type, source_id, target_id, batch_id, status, checksum, error)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT(source_type, source_id) DO UPDATE SET status=EXCLUDED.status, target_id=EXCLUDED.target_id, batch_id=EXCLUDED.batch_id, checksum=EXCLUDED.checksum, error=EXCLUDED.error`,
        [crypto.randomUUID(), sourceType, sourceId, targetId, batch, status, checksum, error],
      );
    };

    // media（先插，content_media FK 才有效）
    for (const att of attachmentByPostId.values()) {
      const mediaId = crypto.randomUUID();
      await tx.execute(
        `INSERT INTO media (id, legacy_id, original_path, storage_key, mime_type, bytes, hash, width, height, alt, caption, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          mediaId,
          att.legacyId,
          att.originalPath,
          att.storageKey,
          att.mimeType,
          att.bytes,
          att.hash,
          att.width,
          att.height,
          att.alt,
          att.caption,
          JSON.stringify(att.metadata),
        ],
      );
      await insertMigration("media", att.legacyId, mediaId, "implemented", sha256(att.originalPath), null);
    }

    const contentByLegacy = new Map();
    const rowsToInsert = [...postRows, ...pageRows].filter((p) => p.post_status !== "auto-draft");

    for (const post of rowsToInsert) {
      const type = post.post_type;
      const path = type === "page" ? pagePathById.get(post.ID) : postPathById.get(post.ID);
      if (!path) continue;

      const aioseoRow = aioseoByPost.get(post.ID);
      const thumbId = metaOf(post.ID, "_thumbnail_id");
      const att = thumbId ? attachmentByPostId.get(String(thumbId)) : null;

      let membersOnlyFlag = 0;
      let levelIds = [];
      const pageLevels = levelsByPageId.get(post.ID);
      const isAccountPage = path.startsWith("/會員會籍戶口/") || path.startsWith("/login/") || accountPageIds.has(post.ID);
      if (!isAccountPage && (pageLevels?.length || membersOnly(post.post_content) || membersOnly(post.post_excerpt))) {
        membersOnlyFlag = 1;
        levelIds = pageLevels || [];
      }
      if (!isAccountPage && post.post_type === "post") {
        const catLevels = new Set();
        for (const rel of termRel) {
          if (rel.object_id !== post.ID) continue;
          const tt = taxByTtId.get(rel.term_taxonomy_id);
          if (!tt || tt.taxonomy !== "category") continue;
          for (const lid of levelsByCategoryId.get(String(tt.term_id)) || []) catLevels.add(lid);
          for (const lid of levelsByCategoryId.get(rel.term_taxonomy_id) || []) catLevels.add(lid);
        }
        if (catLevels.size && !membersOnlyFlag) {
          membersOnlyFlag = 1;
          levelIds = [...catLevels];
        }
      }

      const statusMap = { publish: "publish", future: "future", private: "private", trash: "trash", draft: "draft", pending: "draft" };
      const status = statusMap[post.post_status] || "draft";
      const id = crypto.randomUUID();
      const slug = decodeWpSlug(post.post_name || "") || slugify(post.post_title || "") || `${type}-${post.ID}`;
      const metadata = {
        readSource: "imported",
        wpStatus: post.post_status,
        template: metaOf(post.ID, "_wp_page_template") || undefined,
        menuOrder: Number(post.menu_order) || undefined,
        membershipLevels: membersOnlyFlag ? levelIds : undefined,
      };
      await tx.execute(
        `INSERT INTO content (id, legacy_id, type, slug, public_path, title, body_html, excerpt, status, author_id,
          published_at, published_local, created_at, updated_at, comment_status, meta_title, meta_description,
          image_url, image_alt, image_caption, views, read_minutes, members_only, sticky, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, NULL, $21, $22, $23, $24)`,
        [
          id,
          `${type}:${post.ID}`,
          type,
          slug,
          path,
          post.post_title || "",
          post.post_content || "",
          post.post_excerpt || null,
          status,
          userByLegacy.get(String(post.post_author)) || null,
          wpToIso(post.post_date_gmt),
          wpLocal(post.post_date, wpLocal(post.post_modified)),
          wpToIso(post.post_date_gmt) || new Date().toISOString(),
          wpToIso(post.post_modified_gmt) || new Date().toISOString(),
          post.comment_status || "closed",
          decodeEntities(aioseoRow?.title || metaOf(post.ID, "_aioseo_title") || ""),
          decodeEntities(aioseoRow?.description || metaOf(post.ID, "_aioseo_description") || ""),
          att ? att.originalPath : null,
          att?.alt || null,
          att?.caption || null,
          readMinutes(post.post_content || ""),
          membersOnlyFlag,
          stickyIds.has(post.ID) ? 1 : 0,
          JSON.stringify(metadata),
        ],
      );
      contentByLegacy.set(`${type}:${post.ID}`, { id, status, path });
      await insertMigration(type, String(post.ID), id, "implemented", sha256(`${post.post_title}\n${post.post_content}`), null);

      if (att) {
        await tx.execute(
          `INSERT INTO content_media (content_id, media_id, usage)
           SELECT $1, id, 'featured' FROM media WHERE legacy_id=$2
           ON CONFLICT DO NOTHING`,
          [id, att.legacyId],
        );
      }
      for (const rel of termRel) {
        if (rel.object_id !== post.ID) continue;
        const taxId = taxByTt.get(rel.term_taxonomy_id);
        if (!taxId) continue;
        await tx.execute("INSERT INTO content_taxonomies (content_id, taxonomy_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [id, taxId]);
      }
    }

    for (const rev of revisionRows) {
      const parent = contentByLegacy.get(`post:${rev.post_parent}`);
      if (!parent) continue;
      await tx.execute(
        `INSERT INTO content_revisions (id, content_id, title, body_html, excerpt, meta_title, meta_description, image_url, image_alt, image_caption, categories, tags, status, note, created_at, created_by)
         VALUES ($1, $2, $3, $4, $5, NULL, NULL, NULL, NULL, NULL, NULL, NULL, $6, $7, $8, $9)`,
        [
          crypto.randomUUID(),
          parent.id,
          rev.post_title || "",
          rev.post_content || "",
          rev.post_excerpt || null,
          parent.status,
          `wp-revision:${rev.ID}`,
          wpToIso(rev.post_date_gmt) || new Date().toISOString(),
          userByLegacy.get(String(rev.post_author)) || null,
        ],
      );
      await insertMigration("revision", String(rev.ID), null, "implemented", sha256(rev.post_title || ""), null);
    }

    const commentByLegacy = new Map();
    const orphanComments = [];
    for (const c of comments) {
      const parent = contentByLegacy.get(`post:${c.comment_post_ID}`);
      if (!parent) {
        orphanComments.push(c);
        continue;
      }
      const id = crypto.randomUUID();
      const statusMap = { "1": "approved", "0": "pending", spam: "spam", trash: "trash", "post-trashed": "trash" };
      const snapshot = JSON.stringify({
        name: c.comment_author || "訪客",
        email: c.comment_author_email || "",
        url: c.comment_author_url || "",
        type: c.comment_type || "comment",
      });
      await tx.execute(
        `INSERT INTO comments (id, legacy_id, content_id, parent_id, user_id, author_snapshot, body, status, created_at)
         VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, $8)`,
        [
          id,
          String(c.comment_ID),
          parent.id,
          userByLegacy.get(String(c.comment_user_id)) || null,
          snapshot,
          c.comment_content || "",
          statusMap[c.comment_approved] || "pending",
          wpToIso(c.comment_date_gmt) || new Date().toISOString(),
        ],
      );
      commentByLegacy.set(String(c.comment_ID), id);
      await insertMigration("comment", String(c.comment_ID), id, "implemented", sha256(c.comment_content || ""), null);
    }
    for (const c of comments) {
      if (!c.comment_parent || c.comment_parent === "0") continue;
      const id = commentByLegacy.get(String(c.comment_ID));
      const parentId = commentByLegacy.get(String(c.comment_parent));
      if (id && parentId) await tx.execute("UPDATE comments SET parent_id=$1 WHERE id=$2", [parentId, id]);
    }
    for (const c of orphanComments) {
      await insertMigration("comment", String(c.comment_ID), null, "blocked", null, "父文章未匯入");
    }

    const planByLegacy = new Map();
    for (const level of pmproLevels) {
      const id = crypto.randomUUID();
      const rules = {
        price: Number(level.initial_payment) || 0,
        note: stripTags(level.description || "").slice(0, 300),
        initialPayment: level.initial_payment,
        billingAmount: level.billing_amount,
        cycleNumber: level.cycle_number,
        cyclePeriod: level.cycle_period,
        billingLimit: level.billing_limit,
        trialAmount: level.trial_amount,
        trialLimit: level.trial_limit,
        allowSignups: level.allow_signups,
        expirationNumber: level.expiration_number,
        expirationPeriod: level.expiration_period,
      };
      await tx.execute("INSERT INTO membership_plans (id, legacy_id, name, rules) VALUES ($1, $2, $3, $4)", [
        id,
        String(level.id),
        level.name || `Level ${level.id}`,
        JSON.stringify(rules),
      ]);
      planByLegacy.set(String(level.id), id);
      await insertMigration("plan", String(level.id), id, "implemented", sha256(level.name || ""), null);
    }

    for (const m of pmproMembers) {
      const userId = userByLegacy.get(String(m.user_id));
      const planId = planByLegacy.get(String(m.membership_id));
      if (!userId || !planId) continue;
      const id = crypto.randomUUID();
      await tx.execute(
        "INSERT INTO memberships (id, user_id, plan_id, status, starts_at, expires_at, provider_subscription_id) VALUES ($1, $2, $3, $4, $5, $6, NULL)",
        [id, userId, planId, m.status || "active", wpToIso(m.startdate, gmtOffset), wpToIso(m.enddate, gmtOffset)],
      );
      await insertMigration("membership", `${m.user_id}:${m.membership_id}`, id, "implemented", null, null);
    }

    const putSetting = async (key, value) => {
      await tx.execute("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [key, value]);
    };
    await putSetting("site_title", opt.blogname || "");
    await putSetting("site_description", opt.blogdescription || "");
    if (pageOnFront) {
      const frontPage = rowsToInsert.find((p) => p.ID === pageOnFront);
      if (frontPage) {
        const aioseoRow = aioseoByPost.get(pageOnFront);
        const title = aioseoRow?.title || metaOf(pageOnFront, "_aioseo_title");
        const desc = aioseoRow?.description || metaOf(pageOnFront, "_aioseo_description");
        if (title) await putSetting("home_meta_title", decodeEntities(title));
        if (desc) await putSetting("home_meta_description", decodeEntities(desc));
      }
    }
    await putSetting(
      "wp_import",
      JSON.stringify({ batch, importedAt: new Date().toISOString(), prefix, gmtOffset, permalink, pageOnFront, pageForPosts }),
    );
    await putSetting("seed_version", batch);
    await putSetting("import_version", batch);

    const gapRows = [
      ["pmpro-levels", "implemented", `已匯入 ${pmproLevels.length} 個級別`],
      ["password-hash", "implemented", `已匯入 ${usersRaw.length} 個使用者原密碼 hash`],
      ["media-bytes", "implemented", `已匯入 ${attachmentRows.length} 個附件`],
      ["gtm", "blocked", "未找到容器 ID；仍不注入 GTM"],
      ["wpforms-swpm", "blocked", "wpforms/swpm 資料表不在遷移範圍（保留於原備份）"],
    ];
    for (const [sourceId, status, error] of gapRows) {
      await insertMigration("gap", sourceId, null, status, null, error);
    }

    // —— 驗證（交易內）——
    const counts = {
      users: (await tx.one("SELECT count(*)::int AS c FROM users")).c,
      posts: (await tx.one("SELECT count(*)::int AS c FROM content WHERE type='post'")).c,
      pages: (await tx.one("SELECT count(*)::int AS c FROM content WHERE type='page'")).c,
      comments: (await tx.one("SELECT count(*)::int AS c FROM comments")).c,
      media: (await tx.one("SELECT count(*)::int AS c FROM media")).c,
      revisions: (await tx.one("SELECT count(*)::int AS c FROM content_revisions")).c,
      plans: (await tx.one("SELECT count(*)::int AS c FROM membership_plans")).c,
      memberships: (await tx.one("SELECT count(*)::int AS c FROM memberships")).c,
    };
    return {
      source: {
        users: usersRaw.length,
        posts: postRows.length,
        pages: pageRows.length,
        comments: comments.length,
        attachments: attachmentRows.length,
        revisions: revisionRows.length,
        terms: termTax.length,
        plans: pmproLevels.length,
        memberships: pmproMembers.length,
      },
      imported: counts,
      orphans: orphanComments.length,
    };
  });

  console.log("[import] 完成");
  console.table(summary.source);
  console.table(summary.imported);
  return summary;
}

// CLI entry
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  importWordPress()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error("[import] 失敗:", error.message);
      process.exit(1);
    });
}
