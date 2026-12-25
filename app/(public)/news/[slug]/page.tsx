import { notFound } from "next/navigation";
import { encodeCanonicalPath, siteBase } from "@/lib/html.mjs";
import { getNewsBySlug } from "@/lib/news";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

const siteTitle = "Aaron 世界";

function JsonLd({ data }: { data: unknown }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await getNewsBySlug(slug);
  if (!data) return { title: `找不到這頁 - ${siteTitle}` };
  const url = `${siteBase()}${encodeCanonicalPath(`/news/${slug}/`)}`;
  return {
    title: `${data.title} - 最新資訊 - ${siteTitle}`,
    description: (data.summary || data.title).slice(0, 160),
    alternates: { canonical: url },
    openGraph: { title: data.title, description: data.summary || undefined, url },
  };
}

export default async function NewsDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await getNewsBySlug(slug);
  if (!data) notFound();

  const base = siteBase();
  const url = `${base}${encodeCanonicalPath(`/news/${slug}/`)}`;
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: data.title,
        description: data.summary || undefined,
        url,
        datePublished: data.publishedAt || undefined,
        keywords: data.tags.join(", ") || undefined,
        inLanguage: "zh-Hant",
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "首頁", item: base },
          { "@type": "ListItem", position: 2, name: "最新資訊", item: `${base}/news/` },
          { "@type": "ListItem", position: 3, name: data.title },
        ],
      },
    ],
  };

  return (
    <>
      <JsonLd data={schema} />
      <section className="news-hero">
        <div className="wrap">
          <nav className="news-crumb" aria-label="麵包屑導覽">
            <a href="/">首頁</a>
            <span aria-hidden="true">/</span>
            <a href="/news/">最新資訊</a>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{data.title}</span>
          </nav>
          <p className="news-kicker">{data.category || "最新資訊"}</p>
          <h1>{data.title}</h1>
          <p className="news-article-meta">
            {data.publishedAt ? <time dateTime={data.publishedAt}>{data.publishedAt}</time> : "—"}
            {data.tags.length > 0 ? <span>・{data.tags.join(" / ")}</span> : null}
          </p>
        </div>
      </section>
      <section className="wrap news-article">
        {data.summary ? <p className="summary">{data.summary}</p> : null}
        <div className="body">{data.content}</div>
        <div className="back">
          <a href="/news/">← 返回最新資訊</a>
        </div>
      </section>
    </>
  );
}
