import { latestPosts } from "@/lib/db.mjs";

function esc(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function GET() {
  const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const { rows } = latestPosts({ limit: 20, excludeUncategorized: false });
  const items = rows.map((post: { title: string; path: string; excerpt: string; publishedLocal?: string | null }) => `
    <item>
      <title>${esc(post.title)}</title>
      <link>${site}${post.path}</link>
      <guid>${site}${post.path}</guid>
      <pubDate>${post.publishedLocal ? new Date(post.publishedLocal).toUTCString() : ""}</pubDate>
      <description>${esc(post.excerpt || "")}</description>
    </item>`).join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel>
    <title>Aaron 世界</title>
    <link>${site}/</link>
    <description>Aaron 世界</description>
    ${items}
  </channel></rss>`;
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
