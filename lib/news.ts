import { Pool } from "pg";
import { cached } from "./cache";

// 可選整合：「最新資訊」頁面與 navbar 下拉，資料來自 Hang-v 的 PostgreSQL `news` 表。
// 需要 HANGS_DATABASE_URL 設定才啟用；任何錯誤都降級（列表回空、詳情回 null），不影響網站其他功能。
// 快取：globalThis 記憶體 L1（5 分鐘）+ Redis L2（5 分鐘，fail-open）；DB 錯誤不入 Redis。

export type NewsCard = {
  slug: string;
  title: string;
  summary: string;
  category: string;
  publishedAt: string | null; // YYYY-MM-DD（香港時區）
  tags: string[];
};

export type NewsArticle = NewsCard & { content: string };

type NewsListCacheEntry = { data: NewsCard[]; expires: number };

type NewsGlobal = typeof globalThis & {
  __awNewsPool?: Pool;
  __awNewsListCache?: NewsListCacheEntry;
  __awNewsSlugCache?: Map<string, { data: NewsArticle | null; expires: number }>;
};

const CACHE_TTL_MS = 5 * 60_000; // 成功快取
const ERROR_TTL_MS = 60_000; // 失敗退避，避免 DB 掛掉時每個請求都等 timeout
const DEFAULT_COUNT = 6;
const MAX_COUNT = 20;
const SLUG_CACHE_MAX = 500;

const LIST_SQL = `
SELECT n.slug, n.title, n.summary, n.category,
       to_char(
         (n.published_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Hong_Kong',
         'YYYY-MM-DD'
       ) AS "publishedAt",
       COALESCE(array_agg(t.name ORDER BY nt.created_at) FILTER (WHERE t.id IS NOT NULL), '{}') AS tags
FROM news n
LEFT JOIN news_tags nt ON nt.news_id = n.id
LEFT JOIN tags t ON t.id = nt.tag_id
WHERE n.status = 'published'
GROUP BY n.id
ORDER BY n.published_at DESC NULLS LAST, n.created_at DESC, n.id DESC
`;

const DETAIL_SQL = `
SELECT n.slug, n.title, n.summary, n.content, n.category,
       to_char(
         (n.published_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Hong_Kong',
         'YYYY-MM-DD'
       ) AS "publishedAt",
       COALESCE(array_agg(t.name ORDER BY nt.created_at) FILTER (WHERE t.id IS NOT NULL), '{}') AS tags
FROM news n
LEFT JOIN news_tags nt ON nt.news_id = n.id
LEFT JOIN tags t ON t.id = nt.tag_id
WHERE n.status = 'published' AND n.slug = $1
GROUP BY n.id
`;

export function newsConfigured(): boolean {
  return !!process.env.HANGS_DATABASE_URL?.trim();
}

function configuredCount(): number {
  const raw = Number(process.env.HANGS_NEWS_COUNT);
  if (!Number.isInteger(raw) || raw < 1) return DEFAULT_COUNT;
  return Math.min(raw, MAX_COUNT);
}

function getPool(): Pool | null {
  const connectionString = process.env.HANGS_DATABASE_URL?.trim();
  if (!connectionString) return null;
  const slot = globalThis as NewsGlobal;
  if (!slot.__awNewsPool) {
    const pool = new Pool({
      connectionString,
      max: 3,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 3_000,
      statement_timeout: 5_000,
      query_timeout: 5_000,
      application_name: "aaronwai_news",
    });
    // 必須監聽：idle client 斷線時若無 listener 會 throw unhandled error 弄掛 process
    pool.on("error", (error) => {
      console.error("[news] idle PostgreSQL client error:", error.message);
    });
    slot.__awNewsPool = pool;
  }
  return slot.__awNewsPool;
}

type NewsRow = {
  slug: string;
  title: string;
  summary: string | null;
  category: string | null;
  publishedAt: string | null;
  tags: string[] | null;
  content?: string | null;
};

function toCard(row: NewsRow): NewsCard {
  return {
    slug: row.slug.trim(),
    title: row.title.trim(),
    summary: row.summary?.trim() || "",
    category: row.category?.trim() || "",
    publishedAt: row.publishedAt,
    tags: (row.tags || []).filter(Boolean),
  };
}

/** 全量已發佈新聞卡片（slug/title/summary/category/publishedAt/tags），快取 5 分鐘。 */
export async function getNewsList(): Promise<NewsCard[]> {
  if (!newsConfigured()) return [];

  const slot = globalThis as NewsGlobal;
  const cache = slot.__awNewsListCache;
  if (cache && cache.expires > Date.now()) return cache.data;

  const pool = getPool();
  if (!pool) return [];

  const queryNewsList = async (): Promise<NewsCard[]> => {
    const result = await pool.query<NewsRow>(LIST_SQL);
    return result.rows.map(toCard).filter((row) => row.slug && row.title);
  };

  try {
    const rows = await cached(`aw:news:list:v1`, CACHE_TTL_MS / 1000, queryNewsList);
    slot.__awNewsListCache = { data: rows, expires: Date.now() + CACHE_TTL_MS };
    return rows;
  } catch (error) {
    console.error("[news] list query failed:", error instanceof Error ? error.message : String(error));
    slot.__awNewsListCache = { data: [], expires: Date.now() + ERROR_TTL_MS };
    return [];
  }
}

/** navbar 下拉用：最新 N 篇（預設 HANGS_NEWS_COUNT，上限 20）。 */
export async function getLatestNews(limit?: number): Promise<NewsCard[]> {
  const count = Math.min(
    Number.isInteger(limit) && (limit as number) > 0 ? (limit as number) : configuredCount(),
    MAX_COUNT,
  );
  const list = await getNewsList();
  return list.slice(0, count);
}

/** 單篇文章（含 content），per-slug 快取 5 分鐘；找不到或出錯回 null。 */
export async function getNewsBySlug(slug: string): Promise<NewsArticle | null> {
  if (!newsConfigured() || !slug) return null;

  const slot = globalThis as NewsGlobal;
  const slugCache = (slot.__awNewsSlugCache ||= new Map());
  const slugHit = slugCache.get(slug);
  if (slugHit && slugHit.expires > Date.now()) return slugHit.data;

  const pool = getPool();
  if (!pool) return null;

  const queryNewsBySlug = async (): Promise<NewsArticle | null> => {
    const result = await pool.query<NewsRow>(DETAIL_SQL, [slug]);
    const row = result.rows[0];
    if (row && row.slug.trim() && row.title.trim()) {
      return { ...toCard(row), content: row.content || "" };
    }
    return null;
  };

  let article: NewsArticle | null = null;
  try {
    article = await cached(`aw:news:slug:v1:${encodeURIComponent(slug)}`, CACHE_TTL_MS / 1000, queryNewsBySlug);
  } catch (error) {
    console.error("[news] detail query failed:", error instanceof Error ? error.message : String(error));
  }

  // 簡單的容量上限：超過時淘汰最早插入的條目（Map 迭代序 = 插入序）
  if (slugCache.size >= SLUG_CACHE_MAX) {
    const oldest = slugCache.keys().next().value;
    if (oldest !== undefined) slugCache.delete(oldest);
  }
  slugCache.set(slug, { data: article, expires: Date.now() + CACHE_TTL_MS });
  return article;
}
