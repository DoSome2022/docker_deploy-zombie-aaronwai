export const dynamic = "force-dynamic";

import { sitemapPosts } from "@/lib/db.mjs";
import { canonical, imagesFromHtml, isoOffset, sitemapDocument, urlEntry } from "@/lib/sitemap.mjs";

export async function GET() {
  const { features, posts } = await sitemapPosts();
  const entries: string[] = [];
  if (features) {
    entries.push(
      urlEntry(
        canonical("/features/"),
        isoOffset(features.updatedAt) || "2021-02-27T09:36:04+00:00",
        imagesFromHtml(features.bodyHtml, features.imageUrl),
        "weekly",
        "0.7",
      ),
    );
  }
  for (const post of posts) {
    entries.push(
      urlEntry(canonical(post.path), isoOffset(post.updatedAt), imagesFromHtml(post.bodyHtml, post.imageUrl), "weekly", "0.7"),
    );
  }
  const body = entries.join("\n");
  return new Response(sitemapDocument({ kind: "urlset", stylesheet: "post", body }), {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
