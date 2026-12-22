export const dynamic = "force-dynamic";

import { getDb } from "@/lib/db.mjs";
import { canonical, imagesFromHtml, isoOffset, sitemapDocument, urlEntry } from "@/lib/sitemap.mjs";

export function GET() {
  const db = getDb();
  const features = db
    .prepare("SELECT updated_at, body_html, image_url FROM content WHERE type='page' AND status='publish' AND public_path=?")
    .get("/features/") as { updated_at: string; body_html: string; image_url: string | null } | undefined;
  const posts = db
    .prepare("SELECT public_path, updated_at, body_html, image_url FROM content WHERE type='post' AND status='publish' ORDER BY published_local DESC")
    .all() as { public_path: string; updated_at: string; body_html: string; image_url: string | null }[];
  const entries: string[] = [];
  if (features) {
    entries.push(
      urlEntry(
        canonical("/features/"),
        isoOffset(features.updated_at) || "2021-02-27T09:36:04+00:00",
        imagesFromHtml(features.body_html, features.image_url),
        "weekly",
        "0.7",
      ),
    );
  }
  for (const post of posts) {
    entries.push(
      urlEntry(canonical(post.public_path), isoOffset(post.updated_at), imagesFromHtml(post.body_html, post.image_url), "weekly", "0.7"),
    );
  }
  const body = entries.join("\n");
  return new Response(sitemapDocument({ kind: "urlset", stylesheet: "post", body }), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
