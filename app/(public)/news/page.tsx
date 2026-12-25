import { Pager } from "@/components/chrome";
import { encodeCanonicalPath, siteBase } from "@/lib/html.mjs";
import { getNewsList } from "@/lib/news";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 24;

const siteTitle = "Aaron 世界";

export const metadata: Metadata = {
  title: `最新資訊 - ${siteTitle}`,
  description: "最新資訊：科技、AI 與數碼轉型的趨勢觀察與實戰分享。",
  alternates: { canonical: `${siteBase()}${encodeCanonicalPath("/news/")}` },
};

function JsonLd({ data }: { data: unknown }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

export default async function NewsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const sp = await searchParams;
  const news = await getNewsList();

  const rawPage = Number(sp.page);
  const pages = Math.max(1, Math.ceil(news.length / PAGE_SIZE));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, pages) : 1;
  const items = news.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const base = siteBase();
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "CollectionPage", name: "最新資訊", url: `${base}/news/` },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "首頁", item: base },
          { "@type": "ListItem", position: 2, name: "最新資訊", item: `${base}/news/` },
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
            <span aria-current="page">最新資訊</span>
          </nav>
          <p className="news-kicker">NEWS &amp; INSIGHTS</p>
          <h1>
            最新資訊，
            <br />
            一起睇住趨勢走。
          </h1>
          <p className="sub">AI 應用、流程自動化同中小企數碼轉型嘅觀察與實戰分享，不定期更新。</p>
        </div>
      </section>
      <section className="wrap news-section">
        {items.length === 0 ? (
          <p className="news-empty">暫時未有公開資訊，請稍後再來。</p>
        ) : (
          <>
            <div className="news-grid">
              {items.map((item) => (
                <article className="news-card" key={item.slug}>
                  <span className="cat">{item.category || "最新資訊"}</span>
                  <h2>
                    <a href={`/news/${item.slug}/`}>{item.title}</a>
                  </h2>
                  {item.summary ? <p className="summary">{item.summary}</p> : null}
                  <div className="meta">
                    {item.publishedAt ? <time dateTime={item.publishedAt}>{item.publishedAt}</time> : null}
                    {item.tags.length > 0 ? (
                      <>
                        <span>·</span>
                        <span>{item.tags.slice(0, 3).join(" / ")}</span>
                      </>
                    ) : null}
                  </div>
                  <a className="more" href={`/news/${item.slug}/`}>閱讀全文</a>
                </article>
              ))}
            </div>
            <Pager page={page} total={news.length} pageSize={PAGE_SIZE} href={(p) => (p === 1 ? "/news/" : `/news/?page=${p}`)} />
          </>
        )}
      </section>
    </>
  );
}
