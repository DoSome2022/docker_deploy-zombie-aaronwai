import { batchCommentAction } from "@/lib/actions";
import { listAdminComments } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

function one(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value || "";
}

export default async function CommentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const status = one(sp.status);
  const q = one(sp.q);
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const data = listAdminComments({ status, q, page });
  let batch: { ok: boolean; label: string; error: string }[] = [];
  try {
    batch = one(sp.batch) ? JSON.parse(one(sp.batch)) : [];
  } catch {
    batch = [];
  }
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return (
    <>
      <h1>留言</h1>
      <p>共 {data.total} 則{status ? ` · ${status}` : ""}{q ? ` · 搜尋「${q}」` : ""}</p>
      {one(sp.error) ? <p className="error">{one(sp.error)}</p> : null}
      {batch.length ? (
        <ul>{batch.map((item) => <li key={item.label}>{item.ok ? "成功" : "失敗"} {item.label} {item.error}</li>)}</ul>
      ) : null}
      <form className="filters" action="/admin/comments/">
        <input name="q" defaultValue={q} aria-label="搜尋留言" placeholder="搜尋留言" />
        <select name="status" defaultValue={status} aria-label="狀態">
          <option value="">全部</option>
          <option value="pending">pending</option>
          <option value="approved">approved</option>
          <option value="spam">spam</option>
          <option value="trash">trash</option>
        </select>
        <button className="button" type="submit">篩選</button>
      </form>
      {!data.rows.length ? <p>沒有符合的留言。</p> : (
        <form action={batchCommentAction}>
          <div className="admin-scroll">
            <table>
              <thead><tr><th></th><th>狀態</th><th>作者</th><th>內容</th><th>文章</th></tr></thead>
              <tbody>
                {data.rows.map((row: { id: string; status: string; name: string; body: string; title: string; public_path: string }) => (
                  <tr key={row.id}>
                    <td><input type="checkbox" name="ids" value={row.id} aria-label={`選取 ${row.name}`} /></td>
                    <td>{row.status}</td>
                    <td>{row.name}</td>
                    <td>{row.body}</td>
                    <td><a href={row.public_path}>{row.title}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="filters">
            <select name="status" aria-label="批次狀態">
              <option value="approved">通過</option>
              <option value="pending">待審</option>
              <option value="spam">垃圾</option>
              <option value="trash">垃圾桶</option>
            </select>
            <button className="button" type="submit">套用到已選</button>
          </div>
        </form>
      )}
      <p>
        {page > 1 ? <a href={`/admin/comments/?page=${page - 1}&status=${status}&q=${encodeURIComponent(q)}`}>上一頁</a> : null}
        {" "}{page} / {pages}{" "}
        {page < pages ? <a href={`/admin/comments/?page=${page + 1}&status=${status}&q=${encodeURIComponent(q)}`}>下一頁</a> : null}
      </p>
    </>
  );
}
