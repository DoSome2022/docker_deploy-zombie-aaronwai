export const dynamic = "force-dynamic";

import { getDb } from "@/lib/db.mjs";
import { isoOffset, sitemapDocument, sitemapIndexEntry } from "@/lib/sitemap.mjs";
import { siteBase } from "@/lib/html.mjs";

const FIXED_LASTMOD: Record<string, string> = {
  "pp_video_block-sitemap.xml": "2021-03-06T01:34:31+00:00",
  "category-sitemap.xml": "2026-10-02T02:42:53+00:00",
  "post_tag-sitemap.xml": "2025-07-31T02:04:35+00:00",
};

function lastmodOf(sql: string) {
  const row = getDb().prepare(sql).get() as { d?: string | null } | undefined;
  return isoOffset(row?.d || "");
}

export function GET() {
  const site = siteBase();
  const entries: [string, string | undefined][] = [
    ["post-sitemap.xml", lastmodOf("SELECT max(updated_at) d FROM content WHERE type='post' AND status='publish'")],
    ["page-sitemap.xml", lastmodOf("SELECT max(updated_at) d FROM content WHERE type='page' AND status='publish'")],
    ["pp_video_block-sitemap.xml", FIXED_LASTMOD["pp_video_block-sitemap.xml"]],
    ["category-sitemap.xml", FIXED_LASTMOD["category-sitemap.xml"]],
    ["post_tag-sitemap.xml", FIXED_LASTMOD["post_tag-sitemap.xml"]],
  ];
  const body = entries.map(([name, lastmod]) => sitemapIndexEntry(`${site}/${name}`, lastmod)).join("\n");
  return new Response(sitemapDocument({ kind: "index", stylesheet: "root", index: true, body }), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
