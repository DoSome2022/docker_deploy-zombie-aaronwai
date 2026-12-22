export const dynamic = "force-dynamic";

import { getDb } from "@/lib/db.mjs";
import { canonical, imagesFromHtml, isoOffset, sitemapDocument, urlEntry } from "@/lib/sitemap.mjs";

export function GET() {
  const rows = getDb()
    .prepare("SELECT public_path, updated_at, body_html, image_url FROM content WHERE type='page' AND status='publish' ORDER BY public_path")
    .all() as { public_path: string; updated_at: string; body_html: string; image_url: string | null }[];
  const entries = rows.map((row) => {
    const home = row.public_path === "/";
    return urlEntry(canonical(row.public_path), isoOffset(row.updated_at), imagesFromHtml(row.body_html, row.image_url), home ? "always" : "weekly", home ? "1" : "0.7");
  });
  return new Response(sitemapDocument({ kind: "urlset", stylesheet: "page", body: entries.join("\n") }), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
