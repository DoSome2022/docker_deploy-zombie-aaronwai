export const dynamic = "force-dynamic";

import { siteBase } from "@/lib/html.mjs";

export function GET() {
  return Response.redirect(`${siteBase()}/sitemap.xml`, 302);
}
