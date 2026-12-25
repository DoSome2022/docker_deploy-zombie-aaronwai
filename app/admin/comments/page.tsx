import { moderateAction } from "@/lib/actions";
import { listAdminComments } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

const STATUS_ACTIONS = [
  { value: "approved", label: "通過" },
  { value: "pending", label: "待審" },
  { value: "spam", label: "垃圾" },
];

export default async function CommentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : "";
  const saved = sp.saved === "1";
  const rows = await listAdminComments();
  return (
    <>
      <h1>留言</h1>
      {saved ? <p className="ok">已更新留言狀態。</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <table>
        <thead><tr><th>狀態</th><th>作者</th><th>內容</th><th>文章</th><th></th></tr></thead>
        <tbody>
          {rows.map((row: { id: string; status: string; name: string; body: string; title: string; public_path: string }) => (
            <tr key={row.id}>
              <td>{row.status}</td>
              <td>{row.name}</td>
              <td>{row.body}</td>
              <td><a href={row.public_path}>{row.title}</a></td>
              <td>
                {STATUS_ACTIONS.map((item) => (
                  <form key={item.value} action={moderateAction} style={{ display: "inline-block", marginRight: 4 }}>
                    <input type="hidden" name="id" value={row.id} />
                    <input type="hidden" name="status" value={item.value} />
                    <button type="submit">{item.label}</button>
                  </form>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length ? null : <p className="notice">未有留言。</p>}
    </>
  );
}
