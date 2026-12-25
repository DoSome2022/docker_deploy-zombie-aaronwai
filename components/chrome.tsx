import { logoutAction } from "@/lib/actions";
import { gallery, getFooterMenu, getNavMenu, listCategories, listMonths, popularPosts, widgetSettings } from "@/lib/db.mjs";
import { getLatestNews } from "@/lib/news";
import { assetUrl, formatDate, monthLabel } from "@/lib/html.mjs";
import { sanitizeHtml } from "@/lib/sanitize.mjs";
import { SubmitButton } from "./submit";

type Term = { name: string; slug: string; color: string };
export type Card = {
  id: string;
  title: string;
  path: string;
  excerpt: string;
  image?: string | null;
  imageAlt?: string;
  publishedLocal?: string | null;
  readMinutes?: number | null;
  views?: number | null;
  authorName?: string;
  authorSlug?: string;
  authorAvatar?: string | null;
  categories?: Term[];
  commentCount?: number;
  metadata?: { srcset?: { url: string; width?: number }[] };
};

type MenuItem = { label: string; href: string; children?: { label: string; href: string }[] };

function srcSet(card: Card) {
  return (card.metadata?.srcset || [])
    .filter((item) => item.width)
    .map((item) => `${assetUrl(item.url)} ${item.width}w`)
    .join(", ");
}

export async function Header({ user }: { user: { display_name: string; role?: string } | null }) {
  const nav = (await getNavMenu()) as MenuItem[];
  const news = await getLatestNews();
  return (
    <header className="site-header">
      <div className="wrap topbar">
        <a className="logo" href="/">Aaron 世界<span className="dot" /></a>
        <a className="banner" href="https://homeplace.life" target="_blank" rel="nofollow noreferrer">
          <img src="/wp-content/uploads/2021/01/homepace.png" alt="Banner" width={728} height={90} />
        </a>
        <div className="socials">
          <a className="facebook" href="https://www.facebook.com/hongkonghomeplace/" target="_blank" rel="nofollow noreferrer" aria-label="Facebook">f</a>
          <a className="twitter" href="#" aria-label="Twitter">t</a>
          <a className="instagram" href="#" aria-label="Instagram">i</a>
          <a className="email" href="mailto:info@homeplace.life" aria-label="Email">@</a>
        </div>
      </div>
      <div className="wrap" style={{ position: "relative" }}>
        <input id="nav-toggle" className="nav-toggle" type="checkbox" />
        <label className="nav-burger" htmlFor="nav-toggle">選單</label>
        <ul className="nav">
          {nav.map((item) => (
            <li key={item.label}>
              <a href={item.href}>{item.label}</a>
              {item.children ? (
                <div className="sub">
                  {item.children.map((child) => (
                    <a key={child.label} href={child.href}>{child.label}</a>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
          {news.length ? (
            <li>
              <a href="/news/">最新資訊</a>
              <div className="sub news">
                {news.map((item) => (
                  <a key={item.slug} className="news-link" href={`/news/${item.slug}/`}>
                    <span className="news-title">{item.title}</span>
                    {item.publishedAt ? <time className="news-date" dateTime={item.publishedAt}>{item.publishedAt}</time> : null}
                  </a>
                ))}
              </div>
            </li>
          ) : null}
          <li>{user ? <a href="/會員會籍戶口/">{user.display_name}</a> : <a href="/login/">Log In</a>}</li>
          {user?.role === "admin" ? <li><a href="/admin/">管理</a></li> : null}
          <li>
            <details className="search-pop">
              <summary aria-label="Search">搜尋</summary>
              <form action="/" method="get">
                <input name="s" required placeholder="Type to start your search..." aria-label="Type to start your search..." />
                <button type="submit" aria-label="Submit">Submit</button>
              </form>
            </details>
          </li>
          {user ? (
            <li>
              <form action={logoutAction}>
                <button className="button" type="submit">登出</button>
              </form>
            </li>
          ) : null}
        </ul>
      </div>
    </header>
  );
}

export function PostCards({ posts, columns = 2, insertAdAfter }: { posts: Card[]; columns?: number; insertAdAfter?: number }) {
  const items: Array<Card | "ad"> = [...posts];
  if (insertAdAfter != null && insertAdAfter >= 0 && posts.length > insertAdAfter) {
    items.splice(insertAdAfter, 0, "ad");
  }
  return (
    <div className={`cards cols-${columns}`}>
      {items.map((post, index) =>
        post === "ad" ? (
          <a className="ad-box" key={`ad-${index}`} href="http://homeplace.life" target="_blank" rel="nofollow noreferrer">http://homeplace.life</a>
        ) : (
          <article className="card" key={post.id}>
            <a className="card-media" href={post.path}>
              {post.image ? <img src={post.image} alt={post.imageAlt || post.title} srcSet={srcSet(post) || undefined} sizes="(max-width: 767px) 100vw, 40vw" /> : <span className="ph" />}
            </a>
            <h1><a href={post.path}>{post.title}</a></h1>
            <div className="byline">
              {post.authorSlug ? <a href={`/author/${post.authorSlug}/`}>{post.authorName}</a> : null}
              {post.publishedLocal ? <time dateTime={post.publishedLocal.slice(0, 10)}>{formatDate(post.publishedLocal)}</time> : null}
              {post.views != null ? <span>{post.views} Views</span> : null}
              <a href={`${post.path}#show-comments`}>{post.commentCount || 0}</a>
              {post.readMinutes ? <span>{post.readMinutes} Min Read</span> : null}
            </div>
            {post.excerpt ? <p className="excerpt">{post.excerpt}</p> : null}
            <div className="tags">
              {(post.categories || []).map((cat) => (
                <a key={cat.slug} href={`/category/${cat.slug}/`} style={{ background: cat.color, color: cat.color.toLowerCase() === "#fdd948" ? "#242323" : "#fff" }}>{cat.name}</a>
              ))}
            </div>
            <a className="continue" href={post.path}>Continue Reading</a>
          </article>
        ),
      )}
    </div>
  );
}

export function Pager({ page, total, pageSize, href }: { page: number; total: number; pageSize: number; href: (page: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  return (
    <div className="epcl-pagination section">
      <nav className="nav" aria-label="分頁">
        {page > 1 ? <a href={href(page - 1)} rel="prev">Previous</a> : null}
        <span className="page-number">{`Page ${page} of ${pages}`}</span>
        {page < pages ? <a href={href(page + 1)} rel="next">Next</a> : null}
      </nav>
    </div>
  );
}

export async function Sidebar() {
  const settings = await widgetSettings();
  const popular = await popularPosts(settings.count);
  const categories = (await listCategories()).filter((cat: { count: number }) => cat.count > 0);
  const months = await listMonths();
  return (
    <aside className="sidebar">
      <section className="widget">
        <h2>{settings.popularTitle}</h2>
        {popular.map((post: Card) => (
          <a className="popular" key={post.id} href={post.path}>
            {post.image ? <img src={post.image} alt="" /> : <span className="ph" />}
            <span>
              <h3>{post.title}</h3>
              {post.publishedLocal ? <time dateTime={post.publishedLocal.slice(0, 10)}>{formatDate(post.publishedLocal)}</time> : null}
            </span>
          </a>
        ))}
      </section>
      <section className="widget">
        <h2>{settings.tagcloudTitle}</h2>
        <div className="tagcloud">
          {categories.map((cat: { slug: string; name: string; count: number; color: string }) => (
            <a key={cat.slug} href={`/category/${cat.slug}/`} style={{ background: cat.color, color: cat.color.toLowerCase() === "#fdd948" ? "#242323" : "#fff" }}>
              {cat.name} ({cat.count})
            </a>
          ))}
        </div>
      </section>
      <section className="widget">
        <h2>檔案</h2>
        <ul className="months">
          {months.map((month: { ym: string; count: number }) => (
            <li key={month.ym}><a href={`/${month.ym.replace("-", "/")}/`}>{monthLabel(month.ym)}</a><span>{month.count}</span></li>
          ))}
        </ul>
      </section>
      <section className="widget">
        <h2>社交媒體</h2>
        <div className="soc-list">
          <a href="#"><b>Twitter</b> <span>Follow me!</span></a>
          <a href="https://www.facebook.com/hongkonghomeplace/" target="_blank" rel="nofollow noreferrer"><b>Facebook</b> <span>Follow me!</span></a>
          <a href="#"><b>Instagram</b> <span>Our photos!</span></a>
        </div>
      </section>
      <section className="widget">
        <h2>廣告</h2>
        <a className="ad-box" href="https://homeplace.life" target="_blank" rel="nofollow noreferrer">https://homeplace.life</a>
      </section>
    </aside>
  );
}

export async function Footer() {
  const settings = await widgetSettings();
  const popular = await popularPosts(settings.footerCount);
  const categories = (await listCategories()).filter((cat: { count: number }) => cat.count > 0);
  const shots = await gallery();
  const footerMenu = (await getFooterMenu()) as MenuItem[];
  return (
    <footer>
      <section className="subscribe" style={{ backgroundImage: "linear-gradient(rgba(20,20,20,.55), rgba(20,20,20,.55)), url(/wp-content/uploads/2020/04/bg-subscribe.jpg)" }}>
        <div className="wrap">
          <div>
            <h2>訂閱Aaron博客</h2>
            <p>獲取直接發送到您的電子郵件的最新帖子。</p>
          </div>
          <form method="post" action="http://eepurl.com/hoxFS9" target="_blank">
            <input type="email" name="MERGE0" required placeholder="Enter your email address" aria-label="Enter your email address" />
            <SubmitButton>Submit</SubmitButton>
          </form>
        </div>
      </section>
      <div className="wrap footer-widgets">
        <section className="widget">
          <h2>{settings.popularTitle}</h2>
          {popular.map((post: Card) => (
            <a className="popular" key={post.id} href={post.path}>
              {post.image ? <img src={post.image} alt="" /> : <span className="ph" />}
              <h3>{post.title}</h3>
            </a>
          ))}
        </section>
        <section className="widget">
          <h2>{settings.tagcloudTitle}</h2>
          <div className="tagcloud">
            {categories.map((cat: { slug: string; name: string; count: number; color: string }) => (
              <a key={cat.slug} href={`/category/${cat.slug}/`} style={{ background: cat.color, color: cat.color.toLowerCase() === "#fdd948" ? "#242323" : "#fff" }}>{cat.name}</a>
            ))}
          </div>
        </section>
        <section className="widget">
          <h2>選單</h2>
          <div className="soc-list">
            {footerMenu.map((item) => (
              <a key={`${item.label}-${item.href}`} href={item.href}>{item.label}</a>
            ))}
          </div>
        </section>
        <section className="widget">
          <h2>畫廊</h2>
          <div className="gallery">
            {shots.map((shot: { href: string; thumb: string; title: string }) => (
              <a key={shot.href} href={assetUrl(shot.href)} title={shot.title}><img src={assetUrl(shot.thumb || shot.href)} alt={shot.title || ""} /></a>
            ))}
          </div>
        </section>
      </div>
      <div className="wrap footer-bottom">
        <a className="logo" href="/">Aaron 世界<span className="dot" /></a>
        <a href="#top">回到頂部</a>
      </div>
    </footer>
  );
}

export function Prose({ html }: { html: string }) {
  return <div className="prose" dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
}
