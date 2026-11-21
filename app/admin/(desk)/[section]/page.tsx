import { notFound } from "next/navigation";
import {
  batchContentAction,
  deleteMediaAction,
  saveMediaAction,
  savePlanAction,
  saveSiteAction,
  saveTaxonomyAction,
  uploadMediaAction,
} from "@/lib/actions";
import {
  adminStats,
  listAdminContent,
  listInventory,
  listMedia,
  listPlans,
  listSubmissions,
  listTaxonomiesAdmin,
  listUsers,
  migrationSummary,
  siteSettings,
} from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value || "";
}

function batchOf(raw: string) {
  try {
    return raw ? JSON.parse(raw) as { ok: boolean; label: string; error: string }[] : [];
  } catch {
    return [];
  }
}

function Notices({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const batch = batchOf(one(sp.batch));
  return (
    <>
      {one(sp.saved) === "1" ? <p className="ok">已儲存。</p> : null}
      {one(sp.plan) === "1" ? <p className="ok">已新增級別。結帳仍然不會扣款。</p> : null}
      {one(sp.error) ? <p className="error">{one(sp.error)}</p> : null}
      {batch.length ? <ul>{batch.map((item) => <li key={`${item.label}${item.error}`}>{item.ok ? "成功" : "失敗"} {item.label} {item.error}</li>)}</ul> : null}
    </>
  );
}

function ContentList({ type, sp }: { type: "post" | "page"; sp: Record<string, string | string[] | undefined> }) {
  const q = one(sp.q);
  const status = one(sp.status);
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const sort = one(sp.sort) === "title" ? "title" : "updated";
  const data = listAdminContent({ type, status, q, page, sort });
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const back = type === "post" ? "/admin/posts/" : "/admin/pages/";
  const href = (n: number) => `${back}?page=${n}&q=${encodeURIComponent(q)}&status=${status}&sort=${sort}`;
  return (
    <>
      <h1>{type === "post" ? "文章" : "頁面"}</h1>
      <Notices sp={sp} />
      <p>共 {data.total} 筆{status ? ` · ${status}` : " · 全部狀態"}{q ? ` · 搜尋「${q}」` : ""}</p>
      <form className="filters" action={back}>
        <input name="q" defaultValue={q} aria-label="搜尋標題" placeholder="搜尋標題" />
        <select name="status" defaultValue={status} aria-label="狀態">
          <option value="">全部</option>
          <option value="publish">publish</option>
          <option value="draft">draft</option>
          <option value="future">future</option>
          <option value="trash">trash</option>
        </select>
        <select name="sort" defaultValue={sort} aria-label="排序">
          <option value="updated">最近更新</option>
          <option value="title">標題</option>
        </select>
        <button className="button" type="submit">篩選</button>
      </form>
      {!data.rows.length ? <p>{q || status ? "沒有符合的結果。" : "未有內容。"}</p> : (
        <form action={batchContentAction}>
          <input type="hidden" name="back" value={back} />
          <div className="admin-scroll">
            <table>
              <thead><tr><th></th><th>狀態</th><th>標題</th><th>路徑</th></tr></thead>
              <tbody>
                {data.rows.map((row: { id: string; status: string; title: string; public_path: string }) => (
                  <tr key={row.id}>
                    <td><input type="checkbox" name="ids" value={row.id} aria-label={`選取 ${row.title}`} /></td>
                    <td>{row.status}</td>
                    <td><a href={`/admin/edit/?id=${row.id}`}>{row.title}</a></td>
                    <td><a href={row.public_path}>{row.public_path}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="filters">
            <select name="status" aria-label="批次狀態">
              <option value="publish">publish</option>
              <option value="draft">draft</option>
              <option value="future">future</option>
              <option value="trash">trash</option>
            </select>
            <button className="button" type="submit">套用到已選</button>
          </div>
        </form>
      )}
      <p>{page > 1 ? <a href={href(page - 1)}>上一頁</a> : null} {page} / {pages} {page < pages ? <a href={href(page + 1)}>下一頁</a> : null}</p>
    </>
  );
}

function MediaDesk({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const q = one(sp.q);
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const data = listMedia({ q, page });
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return (
    <>
      <h1>媒體</h1>
      <Notices sp={sp} />
      <p>共 {data.total} 個。原站檔案仍指向 aaronwai.com，bytes／hash 沒有複製。新上傳只留喺本機 data/uploads，上限 8MB。</p>
      <form className="filters" action="/admin/media/">
        <input name="q" defaultValue={q} aria-label="搜尋媒體" placeholder="搜尋 alt 或路徑" />
        <button className="button" type="submit">搜尋</button>
      </form>
      <form action={uploadMediaAction} encType="multipart/form-data">
        <div className="field"><label htmlFor="file">上傳圖片</label><input id="file" name="file" type="file" accept="image/jpeg,image/png,image/gif,image/webp" required /></div>
        <button className="button" type="submit">上傳</button>
      </form>
      {!data.rows.length ? <p>沒有符合的媒體。</p> : (
        <div className="admin-scroll">
          <table>
            <thead><tr><th>預覽</th><th>路徑</th><th>引用</th><th>alt／caption</th></tr></thead>
            <tbody>
              {data.rows.map((row: { id: string; original_path: string; storage_key: string; alt: string; caption: string; refs: number; mime_type: string | null }) => (
                <tr key={row.id}>
                  <td>{row.mime_type?.startsWith("image/") || row.storage_key?.startsWith("http") ? <img src={row.storage_key?.startsWith("http") ? row.storage_key : `/api/media/${row.id}/`} alt={row.alt || ""} width={80} /> : null}</td>
                  <td>{row.original_path}</td>
                  <td>{row.refs}</td>
                  <td>
                    <form action={saveMediaAction}>
                      <input type="hidden" name="id" value={row.id} />
                      <input name="alt" defaultValue={row.alt || ""} aria-label="alt" placeholder="alt" />
                      <input name="caption" defaultValue={row.caption || ""} aria-label="caption" placeholder="caption" />
                      <button type="submit">儲存</button>
                    </form>
                    <form action={deleteMediaAction}>
                      <input type="hidden" name="id" value={row.id} />
                      <button type="submit">刪除</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p>{page > 1 ? <a href={`/admin/media/?page=${page - 1}&q=${encodeURIComponent(q)}`}>上一頁</a> : null} {page} / {pages} {page < pages ? <a href={`/admin/media/?page=${page + 1}&q=${encodeURIComponent(q)}`}>下一頁</a> : null}</p>
    </>
  );
}

function TaxonomyDesk({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const kind = one(sp.kind) === "tag" ? "tag" : "category";
  const rows = listTaxonomiesAdmin(kind);
  const editing = rows.find((row: { id: string }) => row.id === one(sp.id));
  return (
    <>
      <h1>{kind === "category" ? "分類" : "標籤"}</h1>
      <Notices sp={sp} />
      <p><a href="/admin/taxonomies/?kind=category">分類</a> · <a href="/admin/taxonomies/?kind=tag">標籤</a></p>
      <p>顏色沿用公開站觀察值。Carousel image 欄位留空，因為後台沒有匯出圖片。分類可以有上層，標籤沒有。</p>
      <form action={saveTaxonomyAction}>
        <input type="hidden" name="id" value={editing?.id || ""} />
        <input type="hidden" name="kind" value={kind} />
        <div className="field"><label htmlFor="name">名稱</label><input id="name" name="name" required defaultValue={editing?.name || ""} /></div>
        <div className="field"><label htmlFor="slug">代稱</label><input id="slug" name="slug" defaultValue={editing?.slug || ""} /></div>
        <div className="field"><label htmlFor="description">內容說明</label><textarea id="description" name="description" rows={3} defaultValue={editing?.description || ""} /></div>
        <div className="field"><label htmlFor="color">Category Main Color</label><input id="color" name="color" defaultValue={editing?.color || ""} placeholder="#FF486A" /></div>
        {kind === "category" ? (
          <div className="field">
            <label htmlFor="parentId">上層分類</label>
            <select id="parentId" name="parentId" defaultValue={editing?.parent_id || ""}>
              <option value="">無</option>
              {rows.filter((row: { id: string }) => row.id !== editing?.id).map((row: { id: string; name: string }) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </div>
        ) : null}
        <div className="field"><label htmlFor="carouselMediaId">Carousel Image 媒體 ID</label><input id="carouselMediaId" name="carouselMediaId" defaultValue={editing?.carousel_media_id || ""} /></div>
        <button className="button" type="submit">{editing ? "更新" : "新增"}</button>
      </form>
      <div className="admin-scroll">
        <table>
          <thead><tr><th>名稱</th><th>代稱</th><th>上層</th><th>數量</th><th>顏色</th></tr></thead>
          <tbody>
            {rows.map((row: { id: string; name: string; slug: string; parent_name: string | null; count: number; color: string | null }) => (
              <tr key={row.id}>
                <td><a href={`/admin/taxonomies/?kind=${kind}&id=${row.id}`}>{row.name}</a></td>
                <td>{row.slug}</td>
                <td>{row.parent_name || ""}</td>
                <td>{row.count}</td>
                <td>{row.color ? <><i className="swatch" style={{ background: row.color }} />{row.color}</> : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function UsersDesk() {
  const rows = listUsers();
  return (
    <>
      <h1>使用者</h1>
      <p>共 {rows.length} 個。公開 REST 沒有電郵同密碼 hash。後台角色選單見過 Suspended、Pending、SEO Editor、SEO Manager、投稿者，但沒有 capability，所以不能指派。新註冊固定係訂閱者。</p>
      <div className="admin-scroll">
        <table>
          <thead><tr><th>名稱</th><th>代稱</th><th>電郵</th><th>角色</th><th>狀態</th><th>舊 ID</th></tr></thead>
          <tbody>
            {rows.map((row: { id: string; display_name: string; slug: string; email: string | null; roles: string | null; status: string; legacy_id: string | null }) => (
              <tr key={row.id}>
                <td>{row.display_name}</td>
                <td>{row.slug}</td>
                <td>{row.email || "未匯出"}</td>
                <td>{row.roles}</td>
                <td>{row.status}</td>
                <td>{row.legacy_id || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SettingsDesk({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const site = siteSettings();
  const plans = listPlans();
  return (
    <>
      <h1>設定</h1>
      <Notices sp={sp} />
      <form action={saveSiteAction}>
        <div className="field"><label htmlFor="title">網站標題</label><input id="title" name="title" required defaultValue={site.title} /></div>
        <div className="field"><label htmlFor="tagline">網站說明</label><input id="tagline" name="tagline" defaultValue={site.tagline} /></div>
        <label><input type="checkbox" name="anyoneCanRegister" value="1" defaultChecked={site.anyoneCanRegister} /> 任何人均可註冊</label>
        <p>新使用者角色固定係訂閱者。註冊表單沒有角色欄位。</p>
        <div className="field"><label htmlFor="postsPerPage">彙整頁每頁筆數</label><input id="postsPerPage" name="postsPerPage" type="number" min={1} max={50} defaultValue={site.postsPerPage} /></div>
        <div className="field"><label htmlFor="postsPerFeed">Feed 筆數</label><input id="postsPerFeed" name="postsPerFeed" type="number" min={1} max={50} defaultValue={site.postsPerFeed} /></div>
        <label><input type="checkbox" name="blogPublic" value="1" defaultChecked={site.blogPublic} /> 允許搜尋引擎索引</label>
        <p>靜態首頁：{site.frontPage}。文章頁：{site.postsPage}。永久連結：{site.permalink}。日期格式：{site.dateFormat}。時間格式：{site.timeFormat}。每週開始：{site.weekStartsOn}。介面語言同城市時區喺擷取畫面冇選取值，所以留空；文章月份沿用匯出的本地時間。</p>
        <button className="button" type="submit">儲存設定</button>
      </form>
      <h2>會籍級別</h2>
      <p>分類畫面見過呢三個名稱。價錢沒有匯出。這裡新增的級別只係記錄，結帳不會扣款。</p>
      <ul>{plans.map((plan: { id: string; name: string; rules: { price?: number | null } }) => <li key={plan.id}>{plan.name}{plan.rules.price == null ? "（未標價）" : ` ${plan.rules.price}`}</li>)}</ul>
      <form action={savePlanAction}>
        <div className="field"><input name="name" required placeholder="級別名稱" aria-label="級別名稱" /></div>
        <div className="field"><input name="price" placeholder="價錢，可留空" aria-label="價錢" /></div>
        <div className="field"><input name="note" placeholder="備註" aria-label="備註" /></div>
        <button className="button" type="submit">新增級別</button>
      </form>
    </>
  );
}

function InventoryDesk() {
  const stats = adminStats();
  const summary = migrationSummary();
  const items = listInventory();
  const forms = listSubmissions();
  return (
    <>
      <h1>盤點</h1>
      <p>資料庫而家有文章 {stats.posts}、頁面 {stats.pages}、留言 {stats.comments}、使用者 {stats.users}、媒體 {stats.media}。</p>
      <p>{summary.map((item: { status: string; n: number }) => `${item.status} ${item.n}`).join(" · ")}</p>
      <div className="admin-scroll">
        <table>
          <thead><tr><th>狀態</th><th>類型</th><th>項目</th><th>說明</th></tr></thead>
          <tbody>
            {items.map((item: { source_type: string; source_id: string; status: string; error: string | null }) => (
              <tr key={`${item.source_type}:${item.source_id}`}>
                <td>{item.status}</td>
                <td>{item.source_type}</td>
                <td>{item.source_id}</td>
                <td>{item.error}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>表單提交</h2>
      {!forms.length ? <p>未有提交。</p> : (
        <ul>{forms.map((row: { id: string; kind: string; created_at: string; payload: { subject?: string; email?: string } }) => <li key={row.id}>{row.created_at} {row.kind} {row.payload.subject || row.payload.email || ""}</li>)}</ul>
      )}
    </>
  );
}

export default async function SectionPage({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { section } = await params;
  const sp = await searchParams;
  if (section === "posts") return <ContentList type="post" sp={sp} />;
  if (section === "pages") return <ContentList type="page" sp={sp} />;
  if (section === "media") return <MediaDesk sp={sp} />;
  if (section === "taxonomies") return <TaxonomyDesk sp={sp} />;
  if (section === "users") return <UsersDesk />;
  if (section === "settings") return <SettingsDesk sp={sp} />;
  if (section === "inventory") return <InventoryDesk />;
  notFound();
}
