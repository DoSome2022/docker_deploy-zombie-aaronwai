import type { MetadataRoute } from "next";
import { siteSettings } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const settings = siteSettings();
  return {
    rules: settings.blogPublic
      ? { userAgent: "*", allow: "/", disallow: ["/admin/", "/login/", "/api/"] }
      : { userAgent: "*", disallow: "/" },
    sitemap: `${site}/sitemap.xml`,
  };
}
