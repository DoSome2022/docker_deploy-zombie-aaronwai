export const dynamic = "force-dynamic";

import { GET as sitemapIndex } from "../sitemap.xml/route";

export function GET() {
  const res = sitemapIndex();
  return new Response(res.body, { headers: { "Content-Type": "text/xml; charset=utf-8" } });
}
