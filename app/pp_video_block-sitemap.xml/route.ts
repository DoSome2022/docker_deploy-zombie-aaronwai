export const dynamic = "force-dynamic";

import { sitemapDocument } from "@/lib/sitemap.mjs";

export function GET() {
  return new Response(sitemapDocument({ kind: "urlset", stylesheet: "pp_video_block", body: "" }), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
