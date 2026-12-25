import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import {
  checkoutAction,
  commentAction,
  contactAction,
  loginAction,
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
  adjacentPosts,
  getAuthor,
  commentsFor,
  getByPath,
  getMapping,
  hasActiveMembership,
  homePosts,
  incrementViews,
  latestPosts,
  listCategories,
  listPlans,
  listPosts,
  listTags,
  membershipsFor,
  minimalPosts,
  paymentEventsFor,
  twoColumnPosts,
  relatedPosts,
  siteSettings,
  sliderPosts,
  stickyTimelinePosts,
} from "@/lib/db.mjs";
import { encodeCanonicalPath, formatDate, siteBase, stripTags } from "@/lib/html.mjs";
import { sanitizeHtml } from "@/lib/sanitize.mjs";
import { stripeConfigured } from "@/lib/stripe";
import { buildPageJsonLd } from "@/lib/schema.mjs";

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

function JsonLd({ data }: { data: unknown }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

function canonicalUrl(pathname: string) {
  return `${siteBase()}${encodeCanonicalPath(pathname)}`;
}

function breadcrumbsFor(items: { name: string; path: string }[]) {
  return items.map((item) => ({ name: item.name, url: canonicalUrl(item.path) }));
}

export async function generateMetadata({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Query> }): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  const settings = await siteSettings();
  const siteTitle = settings.siteTitle || "Aaron 世界";
  if (one(sp.s) != null) {
    const query = String(one(sp.s) || "").trim();
    return {
      title: query ? `${query} - ${siteTitle}` : `Search - ${siteTitle}`,
      description: settings.siteDescription || undefined,
      robots: { index: false, follow: false },
    };
  }
  if (!slug?.length) {
    const home = await getByPath("/");
    return {
      title: settings.homeMetaTitle || home?.metaTitle || `Home Posts Slider - ${siteTitle}`,
      description: settings.homeMetaDescription || undefined,
      alternates: { canonical: canonicalUrl("/") },
      openGraph: { title: settings.homeMetaTitle || home?.metaTitle || `Home Posts Slider - ${siteTitle}`, url: canonicalUrl("/") },
    };
  }
  if (slug[0] === "category" && slug[1]) {
    const cat = (await listCategories()).find((item: { slug: string; name: string; description?: string }) => item.slug === decodeURIComponent(slug[1]));
    if (!cat) return { title: `找不到這頁 - ${siteTitle}` };
    return {
      title: `${cat.name} - ${siteTitle}`,
      description: stripTags(cat.description || "").slice(0, 160),
      alternates: { canonical: canonicalUrl(`/category/${cat.slug}/`) },
    };
  }
  if (slug[0] === "author" && slug[1]) {
    const author = await getAuthor(decodeURIComponent(slug[1]));
    return { title: author ? `${author.display_name} - ${siteTitle}` : `找不到這頁 - ${siteTitle}` };
  }
  if (slug[0] === "tag" && slug[1]) {
    const tagSlug = decodeURIComponent(slug[1]);
    const tag = (await listTags() as { slug: string; name: string; description?: string }[]).find((item) => item.slug === tagSlug);
    if (!tag) return { title: `找不到這頁 - ${siteTitle}` };
    return {
      title: `${tag.name} - ${siteTitle}`,
      description: stripTags(tag.description || "").slice(0, 160) || undefined,
      alternates: { canonical: canonicalUrl(`/tag/${encodeURIComponent(tag.slug)}/`) },
    };
  }
  if (slug.length === 2 || (slug.length === 4 && slug[2] === "page")) {
    if (/^\d{4}$/.test(slug[0]) && /^(0[1-9]|1[0-2])$/.test(slug[1])) {
      return { title: siteTitle };
    }
  }
  if (slug[0] === "features") {
    return { title: `特色 - ${siteTitle}`, alternates: { canonical: canonicalUrl("/features/") } };
  }
  const content = await getByPath(toPath(slug));
  if (!content) return { title: `找不到這頁 - ${siteTitle}` };
  const locked = content.path.startsWith("/會員會籍戶口/") || content.path === "/login/" || content.membersOnly;
  const pageTitle = content.metaTitle || `${content.title} - ${siteTitle}`;
  return {
    title: pageTitle,
    description: locked ? "會員限定內容，登入或加入會籍後即可閱讀。" : metaText(content.metaDescription || content.excerpt),
    alternates: { canonical: canonicalUrl(content.path) },
    robots: locked || one(sp.preview) === "1" ? { index: false, follow: false } : { index: true, follow: true },
    openGraph: { title: pageTitle, url: canonicalUrl(content.path), images: content.image ? [content.image] : undefined },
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

async function HomeGrid({ page }: { page: number }) {
  const data = await homePosts(page);
  if (outOfRange(page, data.total, data.pageSize)) notFound();
  return (
    <Frame>
      <PostCards posts={data.rows} columns={2} />
      {data.rows.length ? null : <p className="notice">沒有文章。</p>}
      <Pager page={page} total={data.total} pageSize={data.pageSize} href={(n) => (n === 1 ? "/" : `/page/${n}/`)} />
    </Frame>
  );
}

async function Variant({ kind, page = 1, base = "/" }: { kind: string; page?: number; base?: string }) {
  const hrefFor = (n: number) => (n === 1 ? base : `${base}page/${n}/`);
  if (kind === "slider") {
    return (
      <>
        <Slider posts={await sliderPosts()} />
        <HomeGrid page={1} />
      </>
    );
  }
  if (kind === "minimal") {
    const data = await minimalPosts(page, 10);
    if (outOfRange(page, data.total, data.pageSize)) notFound();
    return (
      <Frame sidebar={false}>
        <PostCards posts={data.rows} columns={1} />
        <Pager page={page} total={data.total} pageSize={10} href={hrefFor} />
      </Frame>
    );
  }
  if (kind === "carousel") {
    const data = await minimalPosts(page, 10);
    if (outOfRange(page, data.total, data.pageSize)) notFound();
    return (
      <>
        <Slider posts={await sliderPosts()} />
        <Frame sidebar={false}>
          <PostCards posts={data.rows} columns={1} />
          <Pager page={page} total={data.total} pageSize={10} href={hrefFor} />
        </Frame>
      </>
    );
  }
  if (kind === "categories") {
    const cats = (await listCategories()).filter((cat: { count: number }) => cat.count > 0);
    const data = await latestPosts({ limit: 6 });
    return (
      <Frame sidebar={false}>
        <Slider posts={data.rows} />
        <div className="tagcloud" style={{ marginTop: 24 }}>
          {cats.map((cat: { slug: string; name: string; color: string; count: number }) => (
            <a key={cat.slug} href={`/category/${cat.slug}/`} style={{ background: cat.color, color: cat.color.toLowerCase() === "#fdd948" ? "#242323" : "#fff" }}>{cat.name} ({cat.count})</a>
          ))}
        </div>
      </Frame>
    );
  }
  if (kind === "cols2") {
    const data = await twoColumnPosts(page);
    if (outOfRange(page, data.total, data.pageSize)) notFound();
    return (
      <Frame sidebar={false}>
        <PostCards posts={data.rows} columns={2} insertAdAfter={4} />
        <Pager page={page} total={data.total} pageSize={data.pageSize} href={hrefFor} />
      </Frame>
    );
  }
  const configs: Record<string, { columns: number; pageSize: number; sidebar: boolean; ad: boolean }> = {
    cols3: { columns: 3, pageSize: 12, sidebar: false, ad: true },
    cols4: { columns: 4, pageSize: 11, sidebar: false, ad: true },
    ads: { columns: 2, pageSize: 13, sidebar: true, ad: true },
    sidebar: { columns: 2, pageSize: 13, sidebar: true, ad: true },
  };
  const config = configs[kind] || configs.cols3;
  const data = await stickyTimelinePosts(page, config.pageSize);
  if (outOfRange(page, data.total, data.pageSize)) notFound();
  return (
    <Frame sidebar={config.sidebar}>
      <PostCards posts={data.rows} columns={config.columns} insertAdAfter={config.ad ? 4 : undefined} />
      <Pager page={page} total={data.total} pageSize={config.pageSize} href={hrefFor} />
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
    const settings = await siteSettings();
    if (!search.trim()) {
      return <Frame sidebar={false}><h1>Search results for: &quot;&quot;</h1><p className="notice">請輸入關鍵字。</p></Frame>;
    }
    const result = await listPosts({ search, page, pageSize: 10 });
    if (outOfRange(page, result.total, result.pageSize)) notFound();
    return (
      <Frame sidebar={false}>
        <h1>Search results for: &quot;{search}&quot;</h1>
        {result.rows.length ? <PostCards posts={result.rows} /> : <p className="notice">沒有結果。</p>}
        <Pager page={page} total={result.total} pageSize={result.pageSize} href={(n) => (n === 1 ? `/?s=${encodeURIComponent(search)}` : `/page/${n}/?s=${encodeURIComponent(search)}`)} />
        <JsonLd data={buildPageJsonLd({ siteTitle: settings.siteTitle, siteDescription: settings.siteDescription, path: "/", title: `${search} - ${settings.siteTitle}`, description: settings.siteDescription, search: true, breadcrumbs: [{ name: "Home", url: canonicalUrl("/") }, { name: `Search results for: "${search}"`, url: canonicalUrl("/") }] })} />
      </Frame>
    );
  }

  if (parts.length === 0) {
    const settings = await siteSettings();
    return (
      <>
        <Variant kind="slider" />
        <JsonLd data={buildPageJsonLd({ siteTitle: settings.siteTitle, siteDescription: settings.siteDescription, path: "/", title: settings.homeMetaTitle || `Home Posts Slider - ${settings.siteTitle}`, description: settings.homeMetaDescription || settings.siteDescription, breadcrumbs: [{ name: "Home", url: canonicalUrl("/") }] })} />
      </>
    );
  }

  if (parts[0] === "page" && parts.length === 2) {
    const page = asPage(parts[1]);
    if (!page) notFound();
    if (page === 1) redirect("/");
    return (
      <>
        <Slider posts={await sliderPosts()} />
        <HomeGrid page={page} />
      </>
    );
  }

  if (parts[0] === "features" && (parts.length === 1 || (parts.length === 3 && parts[1] === "page"))) {
    const page = parts.length === 3 ? asPage(parts[2]) : 1;
    if (!page) notFound();
    if (parts.length === 3 && page === 1) redirect("/features/");
    const data = await stickyTimelinePosts(page, 13);
    if (outOfRange(page, data.total, data.pageSize)) notFound();
    const settings = await siteSettings();
    return (
      <Frame sidebar={false}>
        <PostCards posts={data.rows} columns={1} />
        <Pager page={page} total={data.total} pageSize={13} href={(n) => (n === 1 ? "/features/" : `/features/page/${n}/`)} />
        <JsonLd data={buildPageJsonLd({ siteTitle: settings.siteTitle, siteDescription: settings.siteDescription, path: "/features/", title: `特色 - ${settings.siteTitle}`, description: settings.siteDescription, breadcrumbs: [{ name: "Home", url: canonicalUrl("/") }] })} />
      </Frame>
    );
  }

  if (parts.length === 1 || (parts.length === 3 && parts[1] === "page")) {
    const basePath = `/${decodeURIComponent(parts[0])}/`;
    const variantContent = await getByPath(basePath);
    if (variantContent?.type === "page" && HOME_LAYOUT[variantContent.slug]) {
      const page = parts.length === 3 ? asPage(parts[2]) : 1;
      if (!page) notFound();
      if (parts.length === 3 && page === 1) redirect(basePath);
      const settings = await siteSettings();
      return (
        <>
          <Variant kind={HOME_LAYOUT[variantContent.slug]} page={page} base={basePath} />
          <JsonLd data={buildPageJsonLd({ siteTitle: settings.siteTitle, siteDescription: settings.siteDescription, path: basePath, title: `${variantContent.title} - ${settings.siteTitle}`, description: settings.siteDescription, breadcrumbs: [{ name: "Home", url: canonicalUrl("/") }] })} />
        </>
      );
    }
  }

  if (parts[0] === "category" && parts[1] && (parts.length === 2 || (parts.length === 4 && parts[2] === "page"))) {
    const catSlug = decodeURIComponent(parts[1]);
    const cat = (await listCategories()).find((item: { slug: string }) => item.slug === catSlug);
    if (!cat) notFound();
    const page = parts.length === 4 ? asPage(parts[3]) : 1;
    if (!page || (parts.length === 4 && page === 1)) {
      if (page === 1) redirect(`/category/${cat.slug}/`);
      notFound();
    }
    const result = await listPosts({ category: cat.slug, page, pageSize: 10 });
    if (outOfRange(page, result.total, result.pageSize)) notFound();
    const settings = await siteSettings();
    return (
      <Frame sidebar={false}>
        <h1>{cat.name}</h1>
        {cat.description ? <Prose html={cat.description} /> : null}
        {result.rows.length ? <PostCards posts={result.rows} /> : <p className="notice">這個分類未有文章。</p>}
        <Pager page={page} total={result.total} pageSize={10} href={(n) => (n === 1 ? `/category/${cat.slug}/` : `/category/${cat.slug}/page/${n}/`)} />
        <JsonLd data={buildPageJsonLd({ siteTitle: settings.siteTitle, siteDescription: settings.siteDescription, path: `/category/${cat.slug}/`, title: `${cat.name} - ${settings.siteTitle}`, description: stripTags(cat.description || "").slice(0, 160), breadcrumbs: [{ name: "Home", url: canonicalUrl("/") }, { name: cat.name, url: canonicalUrl(`/category/${cat.slug}/`) }] })} />
      </Frame>
    );
  }

  if (parts[0] === "tag" && parts[1] && (parts.length === 2 || (parts.length === 4 && parts[2] === "page"))) {
    const tagSlug = decodeURIComponent(parts[1]);
    const tag = (await listTags() as { slug: string; name: string; description?: string }[]).find((item) => item.slug === tagSlug);
    if (!tag) notFound();
    const page = parts.length === 4 ? asPage(parts[3]) : 1;
    if (!page) notFound();
    if (parts.length === 4 && page === 1) redirect(`/tag/${encodeURIComponent(tag.slug)}/`);
    const result = await listPosts({ tag: tagSlug, page, pageSize: 10 });
    if (outOfRange(page, result.total, result.pageSize)) notFound();
    const settings = await siteSettings();
    return (
      <Frame sidebar={false}>
        <h1>{tag.name}</h1>
        {result.rows.length ? <PostCards posts={result.rows} /> : <p className="notice">這個標籤未有文章。</p>}
        <Pager page={page} total={result.total} pageSize={10} href={(n) => (n === 1 ? `/tag/${encodeURIComponent(tag.slug)}/` : `/tag/${encodeURIComponent(tag.slug)}/page/${n}/`)} />
        <JsonLd data={buildPageJsonLd({ siteTitle: settings.siteTitle, siteDescription: settings.siteDescription, path: `/tag/${encodeURIComponent(tag.slug)}/`, title: `${tag.name} - ${settings.siteTitle}`, description: stripTags(tag.description || "").slice(0, 160), breadcrumbs: [{ name: "Home", url: canonicalUrl("/") }, { name: tag.name, url: canonicalUrl(`/tag/${encodeURIComponent(tag.slug)}/`) }] })} />
      </Frame>
    );
  }

  if (parts[0] === "author" && parts[1] && (parts.length === 2 || (parts.length === 4 && parts[2] === "page"))) {
    const authorSlug = decodeURIComponent(parts[1]);
    const author = await getAuthor(authorSlug);
    if (!author) notFound();
    const page = parts.length === 4 ? asPage(parts[3]) : 1;
    if (!page) notFound();
    if (parts.length === 4 && page === 1) redirect(`/author/${author.slug}/`);
    const result = await listPosts({ author: author.slug, page, pageSize: 10 });
    if (outOfRange(page, result.total, result.pageSize)) notFound();
    return (
      <Frame>
        {result.rows.length ? <PostCards posts={result.rows} /> : <p className="notice">這位作者未有文章。</p>}
        <Pager page={page} total={result.total} pageSize={10} href={(n) => (n === 1 ? `/author/${author.slug}/` : `/author/${author.slug}/page/${n}/`)} />
      </Frame>
    );
  }

  if ((parts.length === 2 || (parts.length === 4 && parts[2] === "page")) && /^\d{4}$/.test(parts[0]) && /^(0[1-9]|1[0-2])$/.test(parts[1])) {
    // The live WordPress site redirects date archives to the homepage.
    permanentRedirect("/");
  }

  const path = toPath(parts);
  const mapping = await getMapping(path);
  if (mapping?.action === "redirect" && mapping.target_path) redirect(mapping.target_path);
  if (mapping?.action === "gone") notFound();
  const content = await getByPath(path);
  if (!content) notFound();
  const preview = one(sp.preview) === "1" && user?.role === "admin";
  if (!isPublic(content) && !preview) notFound();
  // 會員限定 gate：內文已從 WP 全量匯入，必須在 server 端擋下，不能進 HTML/RSC payload。
  // 注意：會員判斷必須是已 await 的 boolean（Promise 是 truthy 會洩漏內文）。
  const memberAllowed = user?.id ? await hasActiveMembership(user.id, content.metadata?.membershipLevels || []) : false;
  if (content.membersOnly && user?.role !== "admin" && !memberAllowed) {
    return <MembersOnlyGate content={content} />;
  }
  if (content.type === "post" && isPublic(content) && !preview) {
    await incrementViews(content.id);
  }
  if (content.type === "page" && HOME_LAYOUT[content.slug]) return <Variant kind={HOME_LAYOUT[content.slug]} />;
  if (content.path === "/login/") return <Login sp={sp} />;
  if (content.path === "/contact/") return <Contact body={content.body} sp={sp} />;
  if (content.path.startsWith("/會員會籍戶口/")) return <Membership content={content} user={user} sp={sp} />;
  if (content.type === "post") return <Single content={content} sp={sp} user={user} />;
  const settings = await siteSettings();
  return (
    <Frame sidebar={false}>
      <h1>{content.title}</h1>
      <Prose html={content.body || ""} />
      <JsonLd data={buildPageJsonLd({ siteTitle: settings.siteTitle, siteDescription: settings.siteDescription, path: content.path, title: content.metaTitle || `${content.title} - ${settings.siteTitle}`, description: stripTags(content.metaDescription || content.excerpt || "").slice(0, 160), breadcrumbs: [{ name: "Home", url: canonicalUrl("/") }, { name: content.title, url: canonicalUrl(content.path) }] })} />
    </Frame>
  );
}

function Login({ sp }: { sp: Query }) {
  const error = one(sp.error);
  const sent = one(sp.sent) === "1";
  const mailed = one(sp.mailed) === "1";
  const dev = one(sp.dev);
  const key = one(sp.key);
  const next = one(sp.next) || "/";
  if (one(sp.action) === "reset_pass" || key) {
    return (
      <Frame sidebar={false}>
        <h1>Lost Password?</h1>
        {error === "rate" ? <p className="error">太頻密，請稍後再試。</p> : null}
        {error === "password" ? <p className="error">密碼至少 8 個字，而且兩次要相同。</p> : null}
        {error === "token" ? <p className="error">重設連結無效或已過期。</p> : null}
        {sent ? (
          <p className="ok">
            {mailed ? "如果帳戶存在，重設連結已寄到你的電郵。" : "如果帳戶存在，重設資料已準備好。郵件未設定，所以沒有寄出。"}
          </p>
        ) : null}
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
      {one(sp.reset) === "1" || one(sp.changed) === "1" ? <p className="ok">密碼已更新，請重新登入。</p> : null}
      {error === "credentials" ? <p className="error">帳號或密碼不正確。</p> : null}
      {error === "rate" ? <p className="error">太頻密，請稍後再試。</p> : null}
      <form action={loginAction}>
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="pmpro_login_form_used" value="1" />
        <div className="field"><label htmlFor="user_login">使用者名稱或電子郵件地址</label><input id="user_login" name="log" autoComplete="username" required /></div>
        <div className="field"><label htmlFor="user_pass">密碼</label><input id="user_pass" name="pwd" type="password" autoComplete="current-password" required /></div>
        <label style={{ display: "block", marginBottom: 12 }}><input type="checkbox" name="rememberme" value="forever" style={{ width: "auto", marginRight: 6 }} /> 保持登入</label>
        <SubmitButton>登入</SubmitButton>
      </form>
      <p><a href="/login/?action=reset_pass">Lost Password?</a></p>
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
      <iframe
        title=""
        aria-hidden="true"
        tabIndex={-1}
        src="data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMSIgaGVpZ2h0PSIxIiB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg=="
        style={{ display: "none" }}
      />
      {map ? <iframe title="地圖" src={map[0]} loading="lazy" referrerPolicy="no-referrer" /> : null}
      {one(sp.sent) === "1" ? (
        <p className="ok">{one(sp.mailed) === "1" ? "已收到，並已電郵通知。" : "已收到。郵件未接上，所以不會對外寄出。"}</p>
      ) : null}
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

function MembersOnlyGate({ content }: { content: { title: string; path: string; image?: string | null; imageAlt?: string } }) {
  return (
    <Frame sidebar={false}>
      <article className="single-article">
        <h1>{content.title}</h1>
        {content.image ? <img className="single-hero" src={content.image} alt={content.imageAlt || content.title} /> : null}
        <p className="notice">
          這篇是會員限定內容。請先 <a href={`/login/?next=${encodeURIComponent(content.path)}`}>登入</a>
          ，或到 <a href="/會員會籍戶口/會員會籍程度/">會員會籍程度</a> 選擇適合的會籍。
        </p>
      </article>
    </Frame>
  );
}

async function Membership({ content, user, sp }: { content: { path: string; title: string; metadata?: { shortcode?: string }; slug: string }; user: { id: string; display_name: string; email?: string } | null; sp: Query }) {
  const code = content.metadata?.shortcode || "";
  const plans = await listPlans();
  const memberships = user ? await membershipsFor(user.id) : [];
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
          <p className="notice">以下會籍已從原 WordPress 網站匯入。{stripeConfigured() ? "結帳會透過 Stripe 安全付款。" : "付款供應商未連接，結帳只會建立「待處理」會籍。"}</p>
          {plans.length ? <ul>{plans.map((plan: { id: string; name: string; rules: { price?: number | null; note?: string } }) => <li key={plan.id}>{plan.name}{plan.rules.price == null ? "（未標價）" : ` ${plan.rules.price}`}</li>)}</ul> : <p>目前沒有已匯入的會籍級別。</p>}
        </>
      ) : null}
      {code === "pmpro_checkout" ? (
        <form action={checkoutAction}>
          <p className="notice">
            {stripeConfigured()
              ? "將透過 Stripe 安全付款；付款完成後會籍會自動啟用。"
              : "付款供應商未連接。送出只會建立「待處理」會籍，不會扣款。"}
          </p>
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
        user && (await paymentEventsFor(user.id)).length ? <ul>{(await paymentEventsFor(user.id)).map((event: { event_id: string; status: string; processed_at: string }) => <li key={event.event_id}>{event.processed_at} {event.status}</li>)}</ul> : <p>沒有發票。</p>
      ) : null}
      {code === "pmpro_billing" ? (
        <p className="notice">{stripeConfigured() ? "信用卡資料由 Stripe 安全處理，本網站不保存卡號。" : "沒有保存信用卡。付款供應商未連接。"}</p>
      ) : null}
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

async function Single({ content, sp, user }: { content: { id: string; title: string; path: string; slug?: string; type?: string; body: string; excerpt?: string; image?: string | null; imageAlt?: string; caption?: string; publishedLocal?: string | null; updatedAt?: string; authorName?: string; authorSlug?: string; categories?: { slug: string; name: string; color: string }[]; tags?: { slug: string; name: string }[]; readMinutes?: number | null; views?: number | null; commentStatus?: string; membersOnly?: boolean; sticky?: boolean; commentCount?: number; metaTitle?: string | null; metaDescription?: string | null; metadata?: { readSource?: string } }; sp: Query; user: { display_name?: string; email?: string } | null }) {
  const note = one(sp.comment);
  const messages: Record<string, string> = {
    pending: "留言已送出，等待審核。",
    rate: "太頻密，請稍後再試。",
    invalid: "請填名稱和有效電郵。",
  };
  const related = await relatedPosts(content, 3);
  const adjacent = await adjacentPosts(content);
  const settings = await siteSettings();
  const shareUrl = canonicalUrl(content.path);
  const shareTitle = encodeURIComponent(content.title);
  return (
    <Frame sidebar={false}>
      <article className="single-article">
        <h1>{content.title}</h1>
        <div className="byline">
          {content.authorSlug ? <a href={`/author/${content.authorSlug}/`}>{content.authorName}</a> : null}
          {content.publishedLocal ? <time dateTime={content.publishedLocal.slice(0, 10)}>{formatDate(content.publishedLocal)}</time> : null}
          {content.views != null ? <span>{content.views} Views</span> : null}
          {content.readMinutes ? <span>{content.readMinutes} Min Read</span> : null}
          <a href={`${content.path}#show-comments`} title={`${content.commentCount ?? 0} Comments`}>{content.commentCount ?? 0}</a>
          <span title="Featured" aria-label="Featured">★</span>
        </div>
        {content.image ? <img className="single-hero" src={content.image} alt={content.imageAlt || content.title} /> : null}
        {content.caption ? <p className="meta">{content.caption}</p> : null}
        <div className="tags">
          {(content.categories || []).map((cat) => <a key={cat.slug} href={`/category/${cat.slug}/`} style={{ background: cat.color, color: cat.color.toLowerCase() === "#fdd948" ? "#242323" : "#fff" }}>{cat.name}</a>)}
          {(content.tags || []).map((tag) => <a key={tag.slug} href={`/tag/${encodeURI(tag.slug)}/`}>{tag.name}</a>)}
        </div>
        <Prose html={content.body || ""} />
        <section id="show-comments" className="comments epcl-comments hidden">
          <div id="comments" className="section hosted">
            <h3 className="comment-reply-title title bordered">
              發佈留言{" "}
              <small><a href="#respond" style={{ display: "none" }}>取消回覆</a></small>
            </h3>
            {note ? <p className={note === "pending" ? "ok" : "error"}>{messages[note] || note}</p> : null}
            <CommentList contentId={content.id} />
            {content.commentStatus === "closed" ? <p>留言已關閉。</p> : (
              <form action={commentAction} id="respond" className="comment-form">
                <input type="hidden" name="contentId" value={content.id} />
                <input type="hidden" name="path" value={content.path} />
                <div className="hp"><input name="hp_field" tabIndex={-1} autoComplete="off" /></div>
                <div className="field"><label htmlFor="comment">留言</label><textarea id="comment" name="comment" required rows={6} placeholder="Comment" /></div>
                <div className="field"><label htmlFor="author">名稱</label><input id="author" name="author" required placeholder="Name" defaultValue={user?.display_name || ""} /></div>
                <div className="field"><label htmlFor="email">電郵</label><input id="email" name="email" type="email" required placeholder="Email" defaultValue={user?.email || ""} /></div>
                <div className="field"><label htmlFor="url">網站</label><input id="url" name="url" type="url" placeholder="Website" /></div>
                <label style={{ display: "block", marginBottom: 12 }}>
                  <input type="checkbox" name="wp-comment-cookies-consent" value="yes" style={{ width: "auto", marginRight: 6 }} />
                  在瀏覽器中儲存顯示名稱、電子郵件地址及個人網站網址，以供下次發佈留言時使用。
                </label>
                <SubmitButton>發佈留言</SubmitButton>
              </form>
            )}
          </div>
        </section>
        <div className="share-buttons section np-bottom">
          <p className="title small">Share Article:</p>
          <div className="epcl-share-bottom">
            <a className="facebook button circle" rel="nofollow noopener" href={`https://www.facebook.com/sharer/sharer.php?u=${shareUrl}`} target="_blank" aria-label="Share on Facebook">f</a>
            <a className="twitter button circle" rel="nofollow noopener" href={`http://twitter.com/share?text=${shareTitle}&url=${shareUrl}`} target="_blank" aria-label="Share on Twitter">t</a>
            <a className="email button circle" rel="nofollow noopener" href={`mailto:?subject=${shareTitle}&body=${shareUrl}`} aria-label="Share by Email">@</a>
            <a className="whatsapp button circle" rel="nofollow noopener" href={`https://api.whatsapp.com/send?text=${shareUrl}`} target="_blank" aria-label="Share on WhatsApp">w</a>
          </div>
          <div className="permalink">
            <input type="text" name="shortlink" value={`${siteBase()}${content.path}`} id="copy-link" readOnly aria-label="Copy Link" />
          </div>
        </div>
        {related.length ? (
          <section className="related section" id="epcl-related-stories">
            <h3 className="title bordered">You might also like</h3>
            <div className="cards cols-3 related-cards">
              {related.map((post: { id: string; path: string; title: string; image?: string | null; imageAlt?: string }) => (
                <article className="card" key={post.id}>
                  <a className="card-media" href={post.path}>
                    {post.image ? <img src={post.image} alt={post.imageAlt || post.title} /> : <span className="ph" />}
                  </a>
                  <h4><a href={post.path}>{post.title}</a></h4>
                </article>
              ))}
            </div>
          </section>
        ) : null}
        {adjacent.next || adjacent.prev ? (
          <section className="siblings section" id="epcl-other-stories">
            <h3 className="title bordered">Other stories</h3>
            <div className="sibling-grid">
              {adjacent.next ? (
                <a className="sibling-card next" href={adjacent.next.path}>
                  {adjacent.next.image ? <img src={adjacent.next.image} alt={adjacent.next.imageAlt || adjacent.next.title} /> : <span className="ph" />}
                  <span className="info">
                    <strong>{adjacent.next.title}</strong>
                    <em>Next Story</em>
                  </span>
                </a>
              ) : null}
              {adjacent.prev ? (
                <a className="sibling-card prev" href={adjacent.prev.path}>
                  {adjacent.prev.image ? <img src={adjacent.prev.image} alt={adjacent.prev.imageAlt || adjacent.prev.title} /> : <span className="ph" />}
                  <span className="info">
                    <strong>{adjacent.prev.title}</strong>
                    <em>Previous Story</em>
                  </span>
                </a>
              ) : null}
            </div>
          </section>
        ) : null}
        <JsonLd data={buildPageJsonLd({
          siteTitle: settings.siteTitle,
          siteDescription: settings.siteDescription,
          path: content.path,
          title: content.metaTitle || `${content.title} - ${settings.siteTitle}`,
          description: stripTags(content.metaDescription || content.excerpt || content.body || "").slice(0, 160),
          content,
          breadcrumbs: [
            { name: "Home", url: canonicalUrl("/") },
            ...(content.categories?.[0] ? [{ name: content.categories[0].name, url: canonicalUrl(`/category/${content.categories[0].slug}/`) }] : []),
            { name: content.title, url: canonicalUrl(content.path) },
          ],
        })} />
      </article>
    </Frame>
  );
}

async function CommentList({ contentId }: { contentId: string }) {
  const comments = await commentsFor(contentId) as { id: string; name: string; body: string; createdAt: string }[];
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
