import { latestPosts, siteSettings } from "@/lib/db.mjs";
import { encodeCanonicalPath, siteBase } from "@/lib/html.mjs";

function esc(value: string) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function cdata(value: string) {
  return `<![CDATA[${String(value || "").replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
}

type FeedPost = {
  id: string;
  title: string;
  path: string;
  slug?: string;
  excerpt?: string;
  body?: string;
  image?: string | null;
  publishedLocal?: string | null;
  authorName?: string;
  categories?: { name: string }[];
  legacyId?: string | null;
};

function rfc822(local?: string | null) {
  if (!local) return "";
  return new Date(`${local}Z`).toUTCString().replace("GMT", "+0000");
}

function rssLink(url: string, slug?: string) {
  const encoded = encodeURIComponent(slug || "").replace(/%[0-9A-F]{2}/g, (match) => match.toLowerCase());
  return `${url}?utm_source=rss&#038;utm_medium=rss&#038;utm_campaign=${encodeURIComponent(encoded)}`;
}

export async function GET() {
  const site = siteBase();
  const settings = await siteSettings();
  const { rows } = (await latestPosts({ limit: 10 })) as { rows: FeedPost[] };
  const lastBuild = rows[0]?.publishedLocal ? rfc822(rows[0].publishedLocal) : rfc822("2026-01-01T00:00:00");
  const items = rows
    .map((post) => {
      const url = `${site}${encodeCanonicalPath(post.path)}`;
      const itemLink = rssLink(url, post.slug);
      const pubDate = rfc822(post.publishedLocal);
      const description = `<p>${esc(post.excerpt || "")}</p>\n<p>The post <a href="${url}">${esc(post.title)}</a> first appeared on <a href="${site}">${esc(settings.siteTitle)}</a>.</p>`;
      const categories = (post.categories || []).map((category) => `\n\t\t<category>${cdata(category.name)}</category>`).join("");
      return `\n<item>
\t\t<title>${esc(post.title)}</title>
\t\t<link>${itemLink}</link>
\t\t<comments>${url}#respond</comments>
\t\t<dc:creator>${cdata(post.authorName || settings.siteTitle)}</dc:creator>
\t\t<pubDate>${pubDate}</pubDate>${categories}
\t\t<guid isPermaLink="false">${esc(post.legacyId ? `${site}/?p=${String(post.legacyId).replace(/^post:/, "")}` : url)}</guid>
\t\t<description>${cdata(description)}</description>
\t\t<content:encoded>${cdata(`<p>${esc(post.excerpt || "")}</p>\n${post.body || ""}`)}</content:encoded>
\t</item>`;
    })
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"
\txmlns:content="http://purl.org/rss/1.0/modules/content/"
\txmlns:wfw="http://wellformedweb.org/CommentAPI/"
\txmlns:dc="http://purl.org/dc/elements/1.1/"
\txmlns:atom="http://www.w3.org/2005/Atom"
\txmlns:sy="http://purl.org/rss/1.0/modules/syndication/"
\txmlns:slash="http://purl.org/rss/1.0/modules/slash/"
\t>
<channel>
\t<title>${esc(settings.siteTitle)}</title>
\t<atom:link href="${site}/feed/" rel="self" type="application/rss+xml" />
\t<link>${site}/</link>
\t<description>${esc(settings.siteDescription)}</description>
\t<lastBuildDate>${lastBuild}</lastBuildDate>
\t<language>zh-HK</language>
\t<sy:updatePeriod>hourly</sy:updatePeriod>
\t<sy:updateFrequency>1</sy:updateFrequency>
\t<generator>Next.js</generator>${items}
</channel>
</rss>`;
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
