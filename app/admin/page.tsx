import { adminStats, migrationSummary } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

export default function AdminHome() {
  const stats = adminStats();
  const summary = migrationSummary();
  const cards = [
    ["文章", stats.posts, "/admin/posts/"],
    ["頁面", stats.pages, "/admin/pages/"],
    ["留言", stats.comments, "/admin/comments/"],
    ["待審留言", stats.pendingComments, "/admin/comments/?status=pending"],
    ["媒體", stats.media, "/admin/media/"],
    ["分類", stats.categories, "/admin/taxonomies/?kind=category"],
    ["標籤", stats.tags, "/admin/taxonomies/?kind=tag"],
    ["使用者", stats.users, "/admin/users/"],
  ];
  return (
    <>
      <h1>總覽</h1>
      <div className="stats">
        {cards.map(([label, n, href]) => (
          <a className="stat" key={label} href={href}><b>{n}</b>{label}</a>
        ))}
      </div>
      <p>草稿 {stats.drafts}。遷移狀態：{summary.map((item: { status: string; n: number }) => `${item.status} ${item.n}`).join(" · ")}</p>
      <p className="notice">公開 REST 匯出係 120 文章、24 頁、5 留言、3 使用者。後台列表曾經顯示 121／25／37／5，未取得授權全量匯出，所以沒有補數。閱讀數只保留首頁卡片上見到的數字，其餘保持空白。</p>
      <p><a href="/admin/inventory/">遷移同 plugin 盤點</a> · <a href="/admin/settings/">設定</a> · <a href="/admin/export/">匯出 JSON</a></p>
    </>
  );
}
