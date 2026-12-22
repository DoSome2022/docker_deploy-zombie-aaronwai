export const dynamic = "force-dynamic";

import { siteBase } from "@/lib/html.mjs";

export function GET() {
  const site = siteBase();
  const body = `Sitemap: ${site}/sitemap.xml
Sitemap: ${site}/sitemap.rss

# START YOAST BLOCK
# ---------------------------
User-agent: *
Disallow:

Sitemap: ${site}/sitemap_index.xml
# ---------------------------
# END YOAST BLOCK
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
