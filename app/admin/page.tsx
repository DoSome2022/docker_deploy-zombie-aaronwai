import { savePlanAction } from "@/lib/actions";
import { currentUser } from "@/lib/auth";
import { blockedItems, listAdminContent, listPlans, migrationSummary, usesDefaultAdminPassword } from "@/lib/db.mjs";
import { stripeConfigured } from "@/lib/stripe";

export const dynamic = "force-dynamic";

export default async function AdminHome() {
  const rows = await listAdminContent();
  const summary = await migrationSummary();
  const gaps = await blockedItems();
  const plans = await listPlans();
  const user = await currentUser();
  const defaultPassword = await usesDefaultAdminPassword();
  return (
    <>
      <h1>內容</h1>
      {defaultPassword ? (
        <p className="notice">
          管理員仍使用預設密碼（dev-admin-change-me）。請到{" "}
          <a href={`/admin/users/?id=${encodeURIComponent(user?.id || "")}`}>用戶管理</a> 設定自訂密碼。
        </p>
      ) : null}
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
      <p>
        公開匯出沒有價錢。{stripeConfigured()
          ? "Stripe 已設定：有價錢的級別結帳時會跳去 Stripe Checkout，付款完成後由 webhook 啟用會籍。"
          : "付款供應商未連接：在這裡新增的級別只供本機記錄，結帳不會扣款。可在 .env.local 設定 STRIPE_SECRET_KEY 啟用 Stripe。"}
      </p>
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
