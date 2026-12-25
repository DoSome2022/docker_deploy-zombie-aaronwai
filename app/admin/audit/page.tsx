import { listAudit } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const rows = (await listAudit(300)) as { id: string; action: string; target: string | null; created_at: string; actor: string }[];
  return (
    <>
      <h1>審計記錄</h1>
      <p className="meta">顯示最近 300 筆系統動作：登入／失敗登入／rate limit、內容、分類、媒體、用戶、設定、選單、留言審核等。</p>
      <table>
        <thead><tr><th>時間 (UTC)</th><th>用戶</th><th>動作</th><th>目標</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.created_at.replace("T", " ").slice(0, 19)}</td>
              <td>{row.actor}</td>
              <td><code>{row.action}</code></td>
              <td>{row.target || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length ? null : <p className="notice">未有審計記錄。</p>}
    </>
  );
}
