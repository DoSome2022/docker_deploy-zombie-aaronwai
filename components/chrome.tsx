import { logoutAction } from "@/lib/actions";
import { gallery, listCategories, listMonths, popularPosts } from "@/lib/db.mjs";
import { formatDate, monthLabel, sanitizeHtml } from "@/lib/html.mjs";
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

const NAV = [
  {
    label: "主頁",
    href: "#",
    children: [
      { label: "主題 帖子滑塊", href: "/" },
      { label: "主題 類別輪播", href: "/home-category-carousel/" },
      { label: "主題 網格：3列", href: "/home-3-columns/" },
      { label: "主題 廣告區", href: "/home-advertising-area/" },
      { label: "主標題最小", href: "/home-minimal/" },
      { label: "在帖子之間刊登廣告", href: "http://aaronwai.com/themes/wordpress/veenv2/home-3-columns/?ads=1" },
    ],
  },
  {
    label: "文章特色",
    href: "#",
    children: [
      { label: "發布格式", href: "#" },
      { label: "無邊全屏寬度", href: "/3-ideas-to-keep-you-healthy-and-strong/" },
      { label: "經典 沒邊欄", href: "/the-meaning-of-health-has-evolved-over-time/" },
    ],
  },
  { label: "標籤", href: "/category/lifestyle/" },
  { label: "筆者", href: "/author/admin/" },
  {
    label: "特色",
    href: "#",
    children: [
      { label: "April 2022 Review", href: "/april-2022-review/" },
      { label: "April 23rd 2022", href: "/april-23rd-2022/" },
      { label: "April 15th 2022", href: "/weekly-april-15th-2022/" },
      { label: "April 9th 2022", href: "/april-9th-2022/" },
      { label: "April 2nd 2022", href: "/weekly-april-2nd-2022/" },
      { label: "March 2022", href: "/march-2022/" },
      { label: "March 26th 2022", href: "/weekly-march-26th-2022/" },
      { label: "March 19th 2022", href: "/march-19th-2022/" },
      { label: "March 12th 2022", href: "/march-12th-2022/" },
      { label: "March 5th 2022", href: "/weekly-march-5th-2022/" },
      { label: "Feb 2022 Review", href: "/feb-2022-review/" },
      { label: "Yearly review 2021", href: "/yearly-review-2021/" },
    ],
  },
  { label: "聯繫", href: "/contact/" },
  {
    label: "付費會員",
    href: "#",
    children: [
      { label: "Your Profile", href: "/會員會籍戶口/your-profile/" },
      { label: "會員會籍戶口", href: "/會員會籍戶口/" },
      { label: "會員會籍程度", href: "/會員會籍戶口/會員會籍程度/" },
      { label: "會員會籍的發票", href: "/會員會籍戶口/會員會籍的發票/" },
      { label: "確認會員會籍", href: "/會員會籍戶口/確認會員會籍/" },
      { label: "會員會籍結帳", href: "/會員會籍戶口/會員會籍結帳/" },
      { label: "會員會籍取消", href: "/會員會籍戶口/會員會籍取消/" },
      { label: "會員會籍付款帳單", href: "/會員會籍戶口/會員會籍付款帳單/" },
    ],
  },
];

function srcSet(card: Card) {
  return (card.metadata?.srcset || [])
    .filter((item) => item.width)
    .map((item) => `${item.url} ${item.width}w`)
    .join(", ");
}

export function Header({ user }: { user: { display_name: string; role?: string } | null }) {
  return (
    <header className="site-header">
      <div className="wrap topbar">
        <a className="logo" href="/">Aaron 世界<span className="dot" /></a>
        <a className="banner" href="https://homeplace.life" target="_blank" rel="nofollow noreferrer">
          <img src="https://aaronwai.com/wp-content/uploads/2021/01/homepace.png" alt="Banner" width={728} height={90} />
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
          {NAV.map((item) => (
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

export function PostCards({ posts, columns = 2 }: { posts: Card[]; columns?: number }) {
  return (
    <div className={`cards cols-${columns}`}>
      {posts.map((post) => (
        <article className="card" key={post.id}>
          <a className="card-media" href={post.path}>
            {post.image ? <img src={post.image} alt={post.imageAlt || post.title} srcSet={srcSet(post) || undefined} sizes="(max-width: 767px) 100vw, 40vw" /> : <span className="ph" />}
          </a>
          <h2><a href={post.path}>{post.title}</a></h2>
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
      ))}
    </div>
  );
}

export function Pager({ page, total, pageSize, href }: { page: number; total: number; pageSize: number; href: (page: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const items: Array<number | "..."> = [];
  for (let i = 1; i <= pages; i += 1) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 1) items.push(i);
    else if (items[items.length - 1] !== "...") items.push("...");
  }
  return (
    <nav className="pager" aria-label="分頁">
      {page > 1 ? <a href={href(page - 1)}>上一頁</a> : null}
      {items.map((item, index) => item === "..." ? <span key={`g${index}`}>...</span> : (
        <a key={item} href={href(item)} className={item === page ? "current" : undefined} aria-current={item === page ? "page" : undefined}>{item}</a>
      ))}
      {page < pages ? <a href={href(page + 1)}>下一頁</a> : null}
    </nav>
  );
}

export function Sidebar() {
  const popular = popularPosts();
  const categories = listCategories().filter((cat: { count: number }) => cat.count > 0);
  const months = listMonths();
  return (
    <aside className="sidebar">
      <section className="widget">
        <h2>熱門帖子</h2>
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
        <h2>標籤雲</h2>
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

export function Footer() {
  const popular = popularPosts();
  const categories = listCategories().filter((cat: { count: number }) => cat.count > 0);
  const shots = gallery();
  return (
    <footer>
      <section className="subscribe" style={{ backgroundImage: "linear-gradient(rgba(20,20,20,.55), rgba(20,20,20,.55)), url(https://aaronwai.com/wp-content/uploads/2020/04/bg-subscribe.jpg)" }}>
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
          <h2>熱門帖子</h2>
          {popular.slice(0, 4).map((post: Card) => (
            <a className="popular" key={post.id} href={post.path}>
              {post.image ? <img src={post.image} alt="" /> : <span className="ph" />}
              <h3>{post.title}</h3>
            </a>
          ))}
        </section>
        <section className="widget">
          <h2>標籤雲</h2>
          <div className="tagcloud">
            {categories.map((cat: { slug: string; name: string; count: number; color: string }) => (
              <a key={cat.slug} href={`/category/${cat.slug}/`} style={{ background: cat.color, color: cat.color.toLowerCase() === "#fdd948" ? "#242323" : "#fff" }}>{cat.name}</a>
            ))}
          </div>
        </section>
        <section className="widget">
          <h2>選單</h2>
          <div className="soc-list">
            <a href="/">主頁</a>
            <a href="/features/">特色</a>
            <a href="#">條款和條件</a>
            <a href="/contact/">聯繫</a>
          </div>
        </section>
        <section className="widget">
          <h2>畫廊</h2>
          <div className="gallery">
            {shots.map((shot: { href: string; thumb: string; title: string }) => (
              <a key={shot.href} href={shot.href} title={shot.title}><img src={shot.thumb || shot.href} alt={shot.title || ""} /></a>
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
