import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  checkoutAction,
  commentAction,
  contactAction,
  loginAction,
  registerAction,
  profileAction,
  resetPasswordAction,
  resetRequestAction,
  cancelAction,
} from "@/lib/actions";
import { currentUser } from "@/lib/auth";
import { Pager, PostCards, Prose, Sidebar } from "@/components/chrome";
import { Slider } from "@/components/slider";
import { SubmitButton } from "@/components/submit";
import {
  getAuthor,
  commentsFor,
  getByPath,
  getMapping,
  homePosts,
  latestPosts,
  listCategories,
  listMonths,
  listPlans,
  listPosts,
  membershipsFor,
  paymentEventsFor,
  siteSettings,
  sliderPosts,
} from "@/lib/db.mjs";
import { formatDate, monthLabel, sanitizeHtml, stripTags } from "@/lib/html.mjs";

export const dynamic = "force-dynamic";

const HOME_LAYOUT: Record<string, string> = {
  "home-posts-slider": "slider",
  "home-minimal": "minimal",
  "home-2-columns": "cols2",
  "home-3-columns": "cols3",
  "home-4-columns": "cols4",
  "home-grid-with-sidebar": "sidebar",
  "home-posts-carousel": "carousel",
  "home-advertising-area": "ads",
  "home-category-carousel": "categories",
};

type Params = { slug?: string[] };
type Query = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function toPath(slug?: string[]) {
  if (!slug?.length) return "/";
  return `/${slug.map((part) => decodeURIComponent(part)).join("/")}/`;
}

function asPage(value: string | undefined) {
  if (!value || !/^\d+$/.test(value)) return null;
  const page = Number(value);
  return page >= 1 ? page : null;
}

function outOfRange(page: number, total: number, pageSize: number) {
  if (page === 1) return false;
  return page > Math.max(1, Math.ceil(total / pageSize));
}

// ponytail: scheduled posts become visible on read, ceiling is no side effect while the process is down; upgrade path is a persistent job runner.
function metaText(value?: string | null) {
  const text = stripTags(value || "").replace(/\[[a-z0-9_:-]+(?:\s[^\]]*)?\]/gi, " ").replace(/\s+/g, " ").trim();
  return text || undefined;
}

function isPublic(content: { status: string; publishedLocal?: string | null }) {
  if (content.status === "publish") return true;
  if (content.status === "future" && content.publishedLocal) {
    return content.publishedLocal.slice(0, 19) <= new Date().toISOString().slice(0, 19);
  }
  return false;
}

export async function generateMetadata({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Query> }): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  if (one(sp.s) != null) return { title: "Search - Aaron 世界", robots: { index: false, follow: false } };
  if (!slug?.length) {
    const home = getByPath("/");
    return { title: home?.metaTitle || "Home Posts Slider - Aaron 世界", alternates: { canonical: "/" } };
  }
  if (slug[0] === "category" && slug[1]) {
    const cat = listCategories().find((item: { slug: string; name: string; description?: string }) => item.slug === decodeURIComponent(slug[1]));
    if (!cat) return { title: "找不到這頁 - Aaron 世界" };
    return { title: `${cat.name} - Aaron 世界`, description: stripTags(cat.description || "").slice(0, 160), alternates: { canonical: `/category/${cat.slug}/` } };
  }
  if (slug[0] === "author" && slug[1]) {
    const author = getAuthor(decodeURIComponent(slug[1]));
    return { title: author ? `${author.display_name} - Aaron 世界` : "找不到這頁 - Aaron 世界" };
  }
  if (slug.length === 2 && /^\d{4}$/.test(slug[0])) {
    return { title: `${monthLabel(`${slug[0]}-${slug[1]}`)} - Aaron 世界` };
  }
  const content = getByPath(toPath(slug));
  if (!content) return { title: "找不到這頁 - Aaron 世界" };
  const locked = content.path.startsWith("/會員會籍戶口/") || content.path === "/login/" || content.membersOnly;
  return {
    title: content.metaTitle || `${content.title} - Aaron 世界`,
    description: metaText(content.metaDescription || content.excerpt),
    alternates: { canonical: content.path },
    robots: locked || !isPublic(content) || one(sp.preview) === "1" ? { index: false, follow: false } : { index: true, follow: true },
    openGraph: { title: content.title, images: content.image ? [content.image] : undefined },
  };
}

function Frame({ children, sidebar = true }: { children: React.ReactNode; sidebar?: boolean }) {
  if (!sidebar) return <div className="wrap" style={{ padding: "24px 0 48px" }}>{children}</div>;
  return (
    <div className="wrap layout">
      <div className="main-col">{children}</div>
      <Sidebar />
    </div>
  );
}

function HomeGrid({ page }: { page: number }) {
  const data = homePosts(page);
  if (outOfRange(page, data.total, data.pageSize)) notFound();
  return (
    <Frame>
      <PostCards posts={data.rows} columns={2} />
      {data.rows.length ? null : <p className="notice">沒有文章。</p>}
      <Pager page={page} total={data.total} pageSize={data.pageSize} href={(n) => (n === 1 ? "/" : `/page/${n}/`)} />
    </Frame>
  );
}

function Variant({ kind }: { kind: string }) {
  if (kind === "carousel") return <Slider posts={sliderPosts()} />;
  if (kind === "slider") {
    return (
      <>
        <Slider posts={sliderPosts()} />
        <HomeGrid page={1} />
      </>
    );
  }
  if (kind === "minimal") {
    const data = latestPosts({ limit: 10, excludeUncategorized: true });
    return (
      <Frame sidebar={false}>
        {data.rows.map((post: { id: string; path: string; title: string; publishedLocal?: string }) => (
          <p key={post.id}><a href={post.path}>{post.title}</a> <small>{post.publishedLocal ? formatDate(post.publishedLocal) : ""}</small></p>
        ))}
      </Frame>
    );
  }
  if (kind === "categories") {
    const cats = listCategories().filter((cat: { count: number }) => cat.count > 0);
    const data = latestPosts({ limit: 6 });
    return (
      <Frame sidebar={false}>
        <div className="tagcloud" style={{ marginBottom: 24 }}>
          {cats.map((cat: { slug: string; name: string; color: string; count: number }) => (
            <a key={cat.slug} href={`/category/${cat.slug}/`} style={{ background: cat.color, color: cat.color.toLowerCase() === "#fdd948" ? "#242323" : "#fff" }}>{cat.name} ({cat.count})</a>
          ))}
        </div>
        <PostCards posts={data.rows} columns={3} />
      </Frame>
    );
  }
  const columns = kind === "cols4" ? 4 : kind === "cols3" ? 3 : 2;
  const limit = columns === 4 ? 8 : columns === 3 ? 9 : 6;
  const data = latestPosts({ limit });
  const sidebar = kind === "cols2" || kind === "sidebar" || kind === "ads";
  return (
    <Frame sidebar={sidebar}>
      {kind === "ads" ? <a className="ad-box" href="https://homeplace.life">https://homeplace.life</a> : null}
      <PostCards posts={data.rows} columns={columns} />
    </Frame>
  );
}

export default async function SitePage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Query> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const parts = slug ?? [];
  const user = await currentUser();
  const search = one(sp.s);

  if (search != null && (parts.length === 0 || (parts[0] === "page" && parts.length === 2))) {
    const page = parts.length === 2 ? asPage(parts[1]) : asPage(one(sp.paged) || "1");
    if (!page) notFound();
    if (!search.trim()) {
      return <Frame><h1>搜尋</h1><p className="notice">請輸入關鍵字。</p></Frame>;
    }
    const result = listPosts({ search, page, pageSize: siteSettings().postsPerPage });
    if (outOfRange(page, result.total, result.pageSize)) notFound();
    return (
      <Frame>
        <h1>搜尋：{search}</h1>
        {result.rows.length ? <PostCards posts={result.rows} /> : <p className="notice">沒有結果。</p>}
        <Pager page={page} total={result.total} pageSize={result.pageSize} href={(n) => (n === 1 ? `/?s=${encodeURIComponent(search)}` : `/page/${n}/?s=${encodeURIComponent(search)}`)} />
      </Frame>
    );
  }

  if (parts.length === 0) return <Variant kind="slider" />;

  if (parts[0] === "page" && parts.length === 2) {
    const page = asPage(parts[1]);
    if (!page) notFound();
    if (page === 1) redirect("/");
    return (
      <>
        <Slider posts={sliderPosts()} />
        <HomeGrid page={page} />
      </>
    );
  }

  if (parts[0] === "category" && parts[1] && (parts.length === 2 || (parts.length === 4 && parts[2] === "page"))) {
    const catSlug = decodeURIComponent(parts[1]);
    const cat = listCategories().find((item: { slug: string }) => item.slug === catSlug);
    if (!cat) notFound();
    const page = parts.length === 4 ? asPage(parts[3]) : 1;
    if (!page || (parts.length === 4 && page === 1)) {
      if (page === 1) redirect(`/category/${cat.slug}/`);
      notFound();
    }
    const result = listPosts({ category: cat.slug, page, pageSize: siteSettings().postsPerPage });
    if (outOfRange(page, result.total, result.pageSize)) notFound();
    return (
      <Frame>
        <h1>{cat.name}</h1>
        {cat.description ? <Prose html={cat.description} /> : null}
        {result.rows.length ? <PostCards posts={result.rows} /> : <p className="notice">這個分類未有文章。</p>}
        <Pager page={page} total={result.total} pageSize={10} href={(n) => (n === 1 ? `/category/${cat.slug}/` : `/category/${cat.slug}/page/${n}/`)} />
      </Frame>
    );
  }

  if (parts[0] === "tag" && parts[1] && (parts.length === 2 || (parts.length === 4 && parts[2] === "page"))) {
    const tagSlug = decodeURIComponent(parts[1]);
    const page = parts.length === 4 ? asPage(parts[3]) : 1;
    if (!page) notFound();
    if (parts.length === 4 && page === 1) redirect(`/tag/${encodeURI(tagSlug)}/`);
    const result = listPosts({ tag: tagSlug, page, pageSize: siteSettings().postsPerPage });
    if (result.total === 0 && page === 1) {
      const known = result.total === 0;
      if (known && page === 1) {
        const probe = listPosts({ tag: tagSlug, page: 1, pageSize: 1 });
        if (probe.total === 0) notFound();
      }
    }
    if (outOfRange(page, result.total, result.pageSize)) notFound();
    return (
      <Frame>
        <h1>{tagSlug}</h1>
        <PostCards posts={result.rows} />
        <Pager page={page} total={result.total} pageSize={10} href={(n) => (n === 1 ? `/tag/${encodeURI(tagSlug)}/` : `/tag/${encodeURI(tagSlug)}/page/${n}/`)} />
      </Frame>
    );
  }

  if (parts[0] === "author" && parts[1] && (parts.length === 2 || (parts.length === 4 && parts[2] === "page"))) {
    const authorSlug = decodeURIComponent(parts[1]);
    const author = getAuthor(authorSlug);
    if (!author) notFound();
    const page = parts.length === 4 ? asPage(parts[3]) : 1;
    if (!page) notFound();
    if (parts.length === 4 && page === 1) redirect(`/author/${author.slug}/`);
    const result = listPosts({ author: author.slug, page, pageSize: siteSettings().postsPerPage });
    if (outOfRange(page, result.total, result.pageSize)) notFound();
    return (
      <Frame>
        <h1>{author.display_name}</h1>
        {author.bio ? <p>{author.bio}</p> : null}
        {result.rows.length ? <PostCards posts={result.rows} /> : <p className="notice">這位作者未有文章。</p>}
        <Pager page={page} total={result.total} pageSize={10} href={(n) => (n === 1 ? `/author/${author.slug}/` : `/author/${author.slug}/page/${n}/`)} />
      </Frame>
    );
  }

  if ((parts.length === 2 || (parts.length === 4 && parts[2] === "page")) && /^\d{4}$/.test(parts[0]) && /^(0[1-9]|1[0-2])$/.test(parts[1])) {
    const ym = `${parts[0]}-${parts[1]}`;
    if (!listMonths().some((month: { ym: string }) => month.ym === ym)) notFound();
    const page = parts.length === 4 ? asPage(parts[3]) : 1;
    if (!page) notFound();
    if (parts.length === 4 && page === 1) redirect(`/${parts[0]}/${parts[1]}/`);
    const result = listPosts({ month: ym, page, pageSize: siteSettings().postsPerPage });
    if (outOfRange(page, result.total, result.pageSize)) notFound();
    return (
      <Frame>
        <h1>{monthLabel(ym)}</h1>
        <PostCards posts={result.rows} />
        <Pager page={page} total={result.total} pageSize={10} href={(n) => (n === 1 ? `/${parts[0]}/${parts[1]}/` : `/${parts[0]}/${parts[1]}/page/${n}/`)} />
      </Frame>
    );
  }

  const path = toPath(parts);
  const mapping = getMapping(path);
  if (mapping?.action === "redirect" && mapping.target_path) redirect(mapping.target_path);
  if (mapping?.action === "gone") notFound();
  const content = getByPath(path);
  if (!content) notFound();
  const staff = user?.role === "admin";
  if (!isPublic(content) && !staff) {
    if (!user) notFound();
    return (
      <Frame sidebar={false}>
        <h1>{content.title}</h1>
        <p className="notice">狀態係 {content.status}，未公開。只有管理員可以預覽。</p>
      </Frame>
    );
  }
  const draftBanner = !isPublic(content) ? <div className="wrap"><p className="notice">管理員預覽。公眾同「看網站」都唔會見到。狀態要改做 publish。</p></div> : null;
  if (content.type === "page" && HOME_LAYOUT[content.slug]) return <Variant kind={HOME_LAYOUT[content.slug]} />;
  if (content.path === "/login/") return <Login sp={sp} />;
  if (content.path === "/contact/") return <Contact body={content.body} sp={sp} />;
  if (content.path.startsWith("/會員會籍戶口/")) return <Membership content={content} user={user} sp={sp} />;
  if (content.type === "post") return <>{draftBanner}<Single content={content} sp={sp} user={user} /></>;
  return (
    <Frame sidebar={false}>
      {draftBanner}
      <h1>{content.title}</h1>
      <Prose html={content.body || ""} />
    </Frame>
  );
}

function Login({ sp }: { sp: Query }) {
  const error = one(sp.error);
  const sent = one(sp.sent) === "1";
  const dev = one(sp.dev);
  const key = one(sp.key);
  const next = one(sp.next) || "/";
  const openRegister = siteSettings().anyoneCanRegister;
  if (one(sp.action) === "register") {
    if (!openRegister) {
      return <Frame sidebar={false}><h1>註冊</h1><p>未開放註冊。</p></Frame>;
    }
    return (
      <Frame sidebar={false}>
        <h1>註冊</h1>
        {error === "rate" ? <p className="error">太頻密，請稍後再試。</p> : null}
        {error === "password" ? <p className="error">密碼至少 8 個字，而且兩次要相同。</p> : null}
        {error && error !== "rate" && error !== "password" ? <p className="error">{error}</p> : null}
        <form action={registerAction}>
          <div className="field"><label htmlFor="name">顯示名稱</label><input id="name" name="name" required autoComplete="nickname" /></div>
          <div className="field"><label htmlFor="email">電郵</label><input id="email" name="email" type="email" required autoComplete="email" /></div>
          <div className="field"><label htmlFor="password">密碼</label><input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" /></div>
          <div className="field"><label htmlFor="again">再輸入一次</label><input id="again" name="again" type="password" required minLength={8} autoComplete="new-password" /></div>
          <SubmitButton>建立帳戶</SubmitButton>
        </form>
        <p><a href="/login/">返回登入</a></p>
      </Frame>
    );
  }
    if (one(sp.action) === "reset_pass" || key) {
    return (
      <Frame sidebar={false}>
        <h1>Lost Password?</h1>
        {error === "rate" ? <p className="error">太頻密，請稍後再試。</p> : null}
        {error === "password" ? <p className="error">密碼至少 8 個字，而且兩次要相同。</p> : null}
        {error === "token" ? <p className="error">重設連結無效或已過期。</p> : null}
        {sent ? <p className="ok">如果帳戶存在，重設資料已準備好。郵件未設定，所以沒有寄出。</p> : null}
        {dev ? <p className="notice">本機重設連結：<a href={`/login/?action=reset_pass&key=${encodeURIComponent(dev)}`}>按此設定新密碼</a></p> : null}
        {key ? (
          <form action={resetPasswordAction} className="field">
            <input type="hidden" name="key" value={key} />
            <label htmlFor="password">新密碼</label>
            <input id="password" name="password" type="password" required minLength={8} />
            <label htmlFor="again">再輸入一次</label>
            <input id="again" name="again" type="password" required minLength={8} />
            <SubmitButton>更新密碼</SubmitButton>
          </form>
        ) : (
          <form action={resetRequestAction}>
            <div className="field"><label htmlFor="log">使用者名稱或電子郵件地址</label><input id="log" name="log" required /></div>
            <SubmitButton>取得重設連結</SubmitButton>
          </form>
        )}
      </Frame>
    );
  }
  return (
    <Frame sidebar={false}>
      <h1>Log In</h1>
      {one(sp.reset) === "1" ? <p className="ok">密碼已更新，請登入。</p> : null}
      {one(sp.registered) === "1" ? <p className="ok">帳戶已建立，請登入。角色係訂閱者，入唔到管理區。</p> : null}
      {error === "credentials" ? <p className="error">帳號或密碼不正確。</p> : null}
      {error === "rate" ? <p className="error">太頻密，請稍後再試。</p> : null}
      <form action={loginAction}>
        <input type="hidden" name="next" value={next} />
        <div className="field"><label htmlFor="user_login">使用者名稱或電子郵件地址</label><input id="user_login" name="log" autoComplete="username" required /></div>
        <div className="field"><label htmlFor="user_pass">密碼</label><input id="user_pass" name="pwd" type="password" autoComplete="current-password" required /></div>
        <SubmitButton>Log In</SubmitButton>
      </form>
      <p><a href="/login/?action=reset_pass">Lost Password?</a></p>
      {openRegister ? <p><a href="/login/?action=register">註冊</a></p> : null}
      <p><a href="/會員會籍戶口/會員會籍程度/">Join Now</a></p>
    </Frame>
  );
}

function Contact({ body, sp }: { body: string; sp: Query }) {
  const map = body.match(/https:\/\/www\.google\.com\/maps\/embed\?[^"'\\\s]+/);
  const error = one(sp.error);
  return (
    <Frame sidebar={false}>
      <h1>聯繫</h1>
      {map ? <iframe title="地圖" src={map[0]} loading="lazy" referrerPolicy="no-referrer" /> : null}
      {one(sp.sent) === "1" ? <p className="ok">已收到。郵件未接上，所以不會對外寄出。</p> : null}
      {error === "invalid" ? <p className="error">請填名稱、標題和內容。</p> : null}
      {error === "email" ? <p className="error">電郵格式不正確。</p> : null}
      {error === "rate" ? <p className="error">太頻密，請稍後再試。</p> : null}
      <form action={contactAction}>
        <div className="hp"><input name="website" tabIndex={-1} autoComplete="off" /></div>
        <div className="field"><input name="your-name" required placeholder="Your Name *" aria-label="Your Name" /></div>
        <div className="field"><input name="your-email" type="email" required placeholder="Your Email *" aria-label="Your Email" /></div>
        <div className="field"><input name="your-subject" required placeholder="Your Subject" aria-label="Your Subject" /></div>
        <div className="field"><textarea name="your-message" required placeholder="Your Message" aria-label="Your Message" rows={6} /></div>
        <SubmitButton>Send</SubmitButton>
      </form>
    </Frame>
  );
}

function Membership({ content, user, sp }: { content: { path: string; title: string; metadata?: { shortcode?: string }; slug: string }; user: { id: string; display_name: string; email?: string } | null; sp: Query }) {
  const code = content.metadata?.shortcode || "";
  const plans = listPlans();
  const memberships = user ? membershipsFor(user.id) : [];
  const error = one(sp.error);
  if (!user && code !== "pmpro_levels" && content.path !== "/會員會籍戶口/會員會籍程度/") {
    return <Frame sidebar={false}><h1>{content.title}</h1><p className="notice"><a href={`/login/?next=${encodeURIComponent(content.path)}`}>Log in to edit your profile.</a></p></Frame>;
  }
  return (
    <Frame sidebar={false}>
      <h1>{content.title}</h1>
      {error ? <p className="error">{error}</p> : null}
      {code === "pmpro_levels" || content.slug === "會員會籍程度" ? (
        <>
          <p className="notice">分類畫面見過 Free、Newsletter、Class 2021 Jan。價錢沒有匯出。未標價的級別不會扣款，結帳只會變成待處理。</p>
          {plans.length ? <ul>{plans.map((plan: { id: string; name: string; rules: { price?: number | null; note?: string } }) => <li key={plan.id}>{plan.name}{plan.rules.price == null ? "（未標價）" : ` ${plan.rules.price}`}</li>)}</ul> : <p>目前沒有已匯入的會籍級別。</p>}
        </>
      ) : null}
      {code === "pmpro_checkout" ? (
        <form action={checkoutAction}>
          <p className="notice">付款供應商未連接。送出只會建立「待處理」會籍，不會扣款。</p>
          {plans.length ? plans.map((plan: { id: string; name: string }) => (
            <label key={plan.id}><input type="radio" name="plan" value={plan.id} required /> {plan.name}</label>
          )) : <p>沒有可加入的會籍。</p>}
          {plans.length ? <SubmitButton>送出</SubmitButton> : null}
        </form>
      ) : null}
      {code === "pmpro_cancel" ? (
        <form action={cancelAction}>
          {one(sp.canceled) === "1" ? <p className="ok">已取消。</p> : null}
          {memberships.map((item: { id: string; plan: string; status: string }) => (
            <label key={item.id}><input type="radio" name="membership" value={item.id} required /> {item.plan} ({item.status})</label>
          ))}
          {memberships.length ? <SubmitButton>取消會籍</SubmitButton> : <p>沒有可取消的會籍。</p>}
        </form>
      ) : null}
      {code === "pmpro_invoice" ? (
        user && paymentEventsFor(user.id).length ? <ul>{paymentEventsFor(user.id).map((event: { event_id: string; status: string; processed_at: string }) => <li key={event.event_id}>{event.processed_at} {event.status}</li>)}</ul> : <p>沒有發票。</p>
      ) : null}
      {code === "pmpro_billing" ? <p className="notice">沒有保存信用卡。付款供應商未連接。</p> : null}
      {code === "pmpro_confirmation" || one(sp.status) === "pending" ? (
        <p>{memberships[0] ? `最新會籍：${memberships[0].plan}（${memberships[0].status}）` : "未有會籍。"}</p>
      ) : null}
      {content.path.endsWith("/your-profile/") ? (
        <form action={profileAction}>
          {one(sp.saved) === "1" ? <p className="ok">已更新。</p> : null}
          <div className="field"><label htmlFor="display_name">顯示名稱</label><input id="display_name" name="display_name" defaultValue={user?.display_name || ""} required /></div>
          <SubmitButton>儲存</SubmitButton>
        </form>
      ) : null}
      {content.path === "/會員會籍戶口/" ? (
        <>
          <p>{user?.display_name} {user?.email ? `· ${user.email}` : ""}</p>
          <ul>{memberships.map((item: { id: string; plan: string; status: string }) => <li key={item.id}>{item.plan} — {item.status}</li>)}</ul>
          {!memberships.length ? <p>未有會籍。</p> : null}
        </>
      ) : null}
    </Frame>
  );
}

function Single({ content, sp, user }: { content: { id: string; title: string; path: string; body: string; image?: string | null; imageAlt?: string; caption?: string; publishedLocal?: string | null; authorName?: string; authorSlug?: string; categories?: { slug: string; name: string; color: string }[]; tags?: { slug: string; name: string }[]; readMinutes?: number | null; views?: number | null; commentStatus?: string; membersOnly?: boolean; metadata?: { readSource?: string } }; sp: Query; user: { display_name?: string; email?: string } | null }) {
  const note = one(sp.comment);
  const messages: Record<string, string> = {
    pending: "留言已送出，等待審核。",
    rate: "太頻密，請稍後再試。",
    invalid: "請填名稱和有效電郵。",
  };
  return (
    <Frame>
      <article>
        <h1>{content.title}</h1>
        <div className="byline">
          {content.authorSlug ? <a href={`/author/${content.authorSlug}/`}>{content.authorName}</a> : null}
          {content.publishedLocal ? <time dateTime={content.publishedLocal.slice(0, 10)}>{formatDate(content.publishedLocal)}</time> : null}
          {content.views != null ? <span>{content.views} Views</span> : null}
          {content.readMinutes ? <span>{content.readMinutes} Min Read{content.metadata?.readSource === "estimated" ? "" : ""}</span> : null}
        </div>
        {content.image ? <img className="single-hero" src={content.image} alt={content.imageAlt || content.title} /> : null}
        {content.caption ? <p className="meta">{content.caption}</p> : null}
        <div className="tags">
          {(content.categories || []).map((cat) => <a key={cat.slug} href={`/category/${cat.slug}/`} style={{ background: cat.color, color: cat.color.toLowerCase() === "#fdd948" ? "#242323" : "#fff" }}>{cat.name}</a>)}
          {(content.tags || []).map((tag) => <a key={tag.slug} href={`/tag/${encodeURI(tag.slug)}/`}>{tag.name}</a>)}
        </div>
        {content.membersOnly ? <p className="notice">這篇在匯出時是會員限定。公開匯出只有限制提示，沒有正文。</p> : null}
        <Prose html={content.body || ""} />
        <section id="show-comments" className="comments">
          <h2>留言</h2>
          {note ? <p className={note === "pending" ? "ok" : "error"}>{messages[note] || note}</p> : null}
          <CommentList contentId={content.id} />
          {content.commentStatus === "closed" ? <p>留言已關閉。</p> : (
            <form action={commentAction}>
              <input type="hidden" name="contentId" value={content.id} />
              <input type="hidden" name="path" value={content.path} />
              <div className="hp"><input name="website" tabIndex={-1} autoComplete="off" /></div>
              <div className="field"><label htmlFor="author">名稱</label><input id="author" name="author" required defaultValue={user?.display_name || ""} /></div>
              <div className="field"><label htmlFor="email">電郵</label><input id="email" name="email" type="email" required defaultValue={user?.email || ""} /></div>
              <div className="field"><label htmlFor="comment">留言</label><textarea id="comment" name="comment" required rows={5} /></div>
              <SubmitButton>送出</SubmitButton>
            </form>
          )}
        </section>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "BlogPosting",
          headline: content.title,
          datePublished: content.publishedLocal,
          author: { "@type": "Person", name: content.authorName },
          image: content.image || undefined,
        }) }} />
      </article>
    </Frame>
  );
}

function CommentList({ contentId }: { contentId: string }) {
  const comments = commentsFor(contentId) as { id: string; name: string; body: string; createdAt: string }[];
  if (!comments.length) return <p>未有留言。</p>;
  return (
    <div>
      {comments.map((comment) => (
        <article className="comment" key={comment.id}>
          <strong>{comment.name}</strong>
          <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(comment.body) }} />
        </article>
      ))}
    </div>
  );
}
