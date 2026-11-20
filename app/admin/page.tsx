import { savePlanAction } from "@/lib/actions";
import { blockedItems, listAdminContent, listPlans, migrationSummary } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

export default function AdminHome() {
  const rows = listAdminContent();
  const summary = migrationSummary();
  const gaps = blockedItems();
  const plans = listPlans();
  return (
    <>
      <h1>內容</h1>
      <p>{summary.map((item: { status: string; n: number }) => `${item.status} ${item.n}`).join(" · ")}</p>
      <table>
        <thead><tr><th>狀態</th><th>類型</th><th>標題</th><th>路徑</th></tr></thead>
        <tbody>
          {rows.map((row: { id: string; status: string; type: string; title: string; public_path: string }) => (
            <tr key={row.id}>
              <td>{row.status}</td>
              <td>{row.type}</td>
              <td><a href={`/admin/edit/?id=${row.id}`}>{row.title}</a></td>
              <td><a href={row.public_path}>{row.public_path}</a></td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>未完成項目</h2>
      <ul>
        {gaps.map((item: { source_type: string; source_id: string; status: string; error: string | null }) => (
          <li key={`${item.source_type}:${item.source_id}`}><b>{item.status}</b> {item.source_type}:{item.source_id} — {item.error}</li>
        ))}
      </ul>
      <h2>會籍級別</h2>
      <p>公開匯出沒有價錢。在這裡新增的級別只供本機記錄，結帳不會扣款。</p>
      <ul>{plans.map((plan: { id: string; name: string }) => <li key={plan.id}>{plan.name}</li>)}</ul>
      <form action={savePlanAction}>
        <div className="field"><input name="name" required placeholder="級別名稱" aria-label="級別名稱" /></div>
        <div className="field"><input name="price" placeholder="價錢，可留空" aria-label="價錢" /></div>
        <div className="field"><input name="note" placeholder="備註" aria-label="備註" /></div>
        <button className="button" type="submit">新增級別</button>
      </form>
    </>
  );
}
