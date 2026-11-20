import type { MetadataRoute } from "next";
import { getDb, listCategories, listMonths, publishedPaths } from "@/lib/db.mjs";

export default function sitemap(): MetadataRoute.Sitemap {
  const site = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const paths = publishedPaths() as { public_path: string; updated_at: string }[];
  const categories = listCategories() as { slug: string }[];
  const months = listMonths() as { ym: string }[];
  const authors = getDb().prepare("SELECT DISTINCT slug FROM users WHERE slug IS NOT NULL").all() as { slug: string }[];
  const urls = [
    ...paths.map((item) => ({ url: `${site}${item.public_path}`, lastModified: item.updated_at })),
    ...categories.map((item) => ({ url: `${site}/category/${item.slug}/` })),
    ...months.map((item) => ({ url: `${site}/${item.ym.replace("-", "/")}/` })),
    ...authors.map((item) => ({ url: `${site}/author/${item.slug}/` })),
  ];
  return urls;
}
