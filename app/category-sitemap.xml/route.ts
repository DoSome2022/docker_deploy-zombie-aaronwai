export const dynamic = "force-dynamic";

import { listCategories } from "@/lib/db.mjs";
import { canonical, sitemapDocument, urlEntry } from "@/lib/sitemap.mjs";

export async function GET() {
  const rows = (await listCategories()) as { slug: string }[];
  const entries = rows.map((row) => urlEntry(canonical(`/category/${row.slug}/`), "2026-10-02T02:42:53+00:00"));
  return new Response(sitemapDocument({ kind: "urlset", stylesheet: "category", body: entries.join("\n") }), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
