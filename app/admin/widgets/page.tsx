import { saveWidgetsAction } from "@/lib/actions";
import { getByPath, getDb, popularPosts, widgetSettings } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

const MODE_LABEL: Record<string, string> = {
  sticky: "置頂 + 最新",
  views: "按瀏覽次數",
  latest: "最新文章",
  manual: "手動指定路徑",
};

export default async function WidgetsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : "";
  const saved = sp.saved === "1";
  const settings = widgetSettings();
  const preview = popularPosts(settings.count) as { id: string; title: string; views?: number | null; path: string }[];
  const manualCheck = settings.manualPaths.map((item) => {
    const post = getByPath(item) as { title: string; type: string; status: string } | null;
    return { path: item, title: post?.title || null, ok: !!post && post.type === "post" && post.status === "publish" };
  });
  const allPosts = getDb()
    .prepare("SELECT title, public_path FROM content WHERE type='post' AND status='publish' ORDER BY published_local DESC")
    .all() as { title: string; public_path: string }[];
  return (
    <>
      <h1>Widget 設定</h1>
      {saved ? <p className="ok">已儲存。</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <p className="notice">
        目前生效來源：<b>{MODE_LABEL[settings.mode] || settings.mode}</b>。
        {settings.mode !== "manual" ? " 手動路徑只會喺「熱門帖子來源」揀「手動指定路徑」並儲存之後先會生效。" : ""}
      </p>
      <form action={saveWidgetsAction} className="widget-form">
        <div className="field"><label>標題（側欄與頁尾）</label><input name="popularTitle" defaultValue={settings.popularTitle} /></div>
        <div className="field"><label>標籤雲標題</label><input name="tagcloudTitle" defaultValue={settings.tagcloudTitle} /></div>
        <div className="field">
          <label>熱門帖子來源（想用手動路徑，必須揀「手動指定路徑」）</label>
          <select name="mode" defaultValue={settings.mode}>
            <option value="sticky">置頂文章 + 最新文章（WordPress 預設，同 live 一致）</option>
            <option value="views">按瀏覽次數（views 最高）</option>
            <option value="latest">最新文章（發布日期）</option>
            <option value="manual">手動指定路徑</option>
          </select>
        </div>
        <div className="field"><label>側欄顯示數量（1–20）</label><input name="count" type="number" min={1} max={20} defaultValue={settings.count} /></div>
        <div className="field"><label>頁尾顯示數量（1–20）</label><input name="footerCount" type="number" min={1} max={20} defaultValue={settings.footerCount} /></div>
        <div className="field">
          <label>手動路徑（每行一個，只在「手動指定路徑」時使用，按次序顯示）</label>
          <textarea name="manualPaths" rows={8} defaultValue={settings.manualPaths.join("\n")} placeholder="/文章路徑/ 或直接填文章標題／slug" />
          <p className="meta">可以填 `/血氧/`、`血氧`（文章標題或 slug 會自動轉成路徑），無法對應現有文章嘅項目唔會顯示。</p>
        </div>
        <button className="button" type="submit">儲存設定</button>
      </form>
      {manualCheck.length ? (
        <section className="admin-section">
          <h2>手動路徑檢查</h2>
          <ul>
            {manualCheck.map((item) => (
              <li key={item.path}>
                <code>{item.path}</code>{" "}
                {item.ok ? <span className="ok" style={{ padding: "2px 8px" }}>✓ {item.title}</span> : <span className="error" style={{ padding: "2px 8px" }}>✗ 找不到文章，唔會顯示</span>}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="admin-section">
        <h2>目前預覽（{MODE_LABEL[settings.mode] || settings.mode}，側欄 {settings.count} 篇）</h2>
        <ol>
          {preview.map((post) => (
            <li key={post.id}>
              <a href={post.path}>{post.title}</a> <span className="meta">{post.path} · views: {post.views ?? 0}</span>
            </li>
          ))}
        </ol>
        {preview.length ? null : <p className="notice">目前沒有可顯示的文章。</p>}
      </section>
      <section className="admin-section">
        <h2>可用文章路徑（{allPosts.length}）</h2>
        <details>
          <summary>展開文章標題同路徑列表（複製去「手動路徑」用）</summary>
          <table>
            <thead><tr><th>標題</th><th>路徑</th></tr></thead>
            <tbody>
              {allPosts.map((post) => (
                <tr key={post.public_path}>
                  <td>{post.title}</td>
                  <td><code>{post.public_path}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>
    </>
  );
}
