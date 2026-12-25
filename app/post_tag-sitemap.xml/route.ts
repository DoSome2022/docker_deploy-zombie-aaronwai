export const dynamic = "force-dynamic";

import { listTags } from "@/lib/db.mjs";
import { canonical, sitemapDocument, urlEntry } from "@/lib/sitemap.mjs";

export async function GET() {
  const rows = (await listTags()) as { slug: string }[];
  const entries = rows.map((row) => urlEntry(canonical(`/tag/${encodeURIComponent(row.slug)}/`), "2025-07-31T02:04:35+00:00"));
  return new Response(sitemapDocument({ kind: "urlset", stylesheet: "post_tag", body: entries.join("\n") }), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
