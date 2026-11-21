import { feedPosts, siteSettings } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

function esc(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function cdata(value: string) {
  return `<![CDATA[${value.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
}

export async function GET() {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const site = siteSettings();
  const items = feedPosts().map((post: { title: string; path: string; html: string; publishedLocal?: string | null }) => `
    <item>
      <title>${esc(post.title)}</title>
      <link>${siteUrl}${post.path}</link>
      <guid>${siteUrl}${post.path}</guid>
      <pubDate>${post.publishedLocal ? new Date(post.publishedLocal).toUTCString() : ""}</pubDate>
      <description>${cdata(post.html)}</description>
    </item>`).join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel>
    <title>${esc(site.title)}</title>
    <link>${siteUrl}/</link>
    <description>${esc(site.tagline)}</description>
    ${items}
  </channel></rss>`;
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
