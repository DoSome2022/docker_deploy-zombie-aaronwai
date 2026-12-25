export const dynamic = "force-dynamic";

import { GET as sitemapIndex } from "../sitemap.xml/route";

export async function GET() {
  const res = await sitemapIndex();
  return new Response(res.body, { headers: { "Content-Type": "text/xml; charset=utf-8" } });
}
