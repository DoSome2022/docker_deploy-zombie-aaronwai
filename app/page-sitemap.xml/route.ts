export const dynamic = "force-dynamic";

import { sitemapPages } from "@/lib/db.mjs";
import { canonical, imagesFromHtml, isoOffset, sitemapDocument, urlEntry } from "@/lib/sitemap.mjs";

export async function GET() {
  const rows = await sitemapPages();
  const entries = rows.map((row: { path: string; updatedAt: string; bodyHtml: string; imageUrl: string | null }) => {
    const home = row.path === "/";
    return urlEntry(canonical(row.path), isoOffset(row.updatedAt), imagesFromHtml(row.bodyHtml, row.imageUrl), home ? "always" : "weekly", home ? "1" : "0.7");
  });
  return new Response(sitemapDocument({ kind: "urlset", stylesheet: "page", body: entries.join("\n") }), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
