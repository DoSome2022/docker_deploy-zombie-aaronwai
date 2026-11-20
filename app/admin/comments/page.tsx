import { moderateAction } from "@/lib/actions";
import { listAdminComments } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

export default function CommentsPage() {
  const rows = listAdminComments();
  return (
    <>
      <h1>留言</h1>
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
                <form action={moderateAction}>
                  <input type="hidden" name="id" value={row.id} />
                  <button name="status" value="approved" type="submit">通過</button>
                  <button name="status" value="pending" type="submit">待審</button>
                  <button name="status" value="spam" type="submit">垃圾</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
