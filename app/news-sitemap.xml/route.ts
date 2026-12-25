export const dynamic = "force-dynamic";

import { getNewsList } from "@/lib/news";
import { canonical, sitemapDocument, urlEntry } from "@/lib/sitemap.mjs";

// 最新資訊 sitemap（雲 DB）；DB 不可達時仍會列出 /news/ 本身。
export async function GET() {
  const news = await getNewsList();
  const entries = [urlEntry(canonical("/news/"), undefined, [], "weekly", "0.7")];
  for (const item of news) {
    entries.push(urlEntry(canonical(`/news/${item.slug}/`), item.publishedAt || undefined, [], "monthly", "0.6"));
  }
  const body = entries.join("\n");
  return new Response(sitemapDocument({ kind: "urlset", stylesheet: "news", body }), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
