import { deleteUserAction, saveUserAction } from "@/lib/actions";
import { currentUser } from "@/lib/auth";
import { getUserById, listAdminUsers } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

type UserRow = {
  id: string;
  display_name: string;
  slug: string | null;
  email: string | null;
  role: string | null;
  status: string;
  bio: string | null;
  avatar: string | null;
  url: string | null;
  has_password: boolean;
  post_count: number;
};

function UserFields({ user }: { user?: UserRow | null }) {
  return (
    <>
      <div className="field"><label>顯示名稱</label><input name="displayName" required defaultValue={user?.display_name || ""} /></div>
      <div className="field"><label>Slug</label><input name="slug" required defaultValue={user?.slug || ""} /></div>
      <div className="field"><label>電郵</label><input name="email" type="email" defaultValue={user?.email || ""} /></div>
      <div className="field"><label>個人簡介</label><textarea name="bio" rows={3} defaultValue={user?.bio || ""} /></div>
      <div className="field"><label>頭像 URL</label><input name="avatar" defaultValue={user?.avatar || ""} /></div>
      <div className="field"><label>網站</label><input name="url" defaultValue={user?.url || ""} /></div>
      <div className="field">
        <label>角色</label>
        <select name="role" defaultValue={user?.role || "author"}>
          <option value="admin">admin</option>
          <option value="author">author</option>
          <option value="subscriber">subscriber</option>
        </select>
      </div>
      <div className="field">
        <label>狀態</label>
        <select name="status" defaultValue={user?.status || "active"}>
          <option value="active">active</option>
          <option value="disabled">disabled</option>
        </select>
      </div>
      <div className="field">
        <label>{user ? "新密碼（留空即不改）" : "密碼（最少 8 個字）"}</label>
        <input name="password" type="password" autoComplete="new-password" minLength={user ? undefined : 8} required={!user} />
      </div>
    </>
  );
}

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" ? sp.id : "";
  const error = typeof sp.error === "string" ? sp.error : "";
  const saved = sp.saved === "1";
  const deleted = sp.deleted === "1";
  const me = await currentUser();
  const users = (await listAdminUsers()) as UserRow[];
  const editId = id && id !== "new" ? id : "";
  const editing = editId ? await getUserById(editId) : null;
  return (
    <>
      <h1>用戶</h1>
      {saved ? <p className="ok">已儲存。</p> : null}
      {deleted ? <p className="ok">已刪除。</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {me?.id === editId ? <p className="notice">你正編輯自己的帳戶。設定新密碼後，其他裝置的登入會被登出。</p> : null}
      <table>
        <thead><tr><th>顯示名稱</th><th>Slug</th><th>電郵</th><th>角色</th><th>狀態</th><th>文章</th><th>密碼</th><th></th></tr></thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id}>
              <td>{user.display_name}{user.id === me?.id ? "（你）" : ""}</td>
              <td>{user.slug}</td>
              <td>{user.email || "—"}</td>
              <td>{user.role || "—"}</td>
              <td>{user.status}</td>
              <td>{user.post_count}</td>
              <td>{user.has_password ? "已設定" : "未設定"}</td>
              <td><a href={`/admin/users/?id=${user.id}`}>編輯</a></td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing ? (
        <section className="admin-section">
          <h2>編輯用戶：{editing.display_name}</h2>
          <form action={saveUserAction} className="user-form">
            <input type="hidden" name="id" value={editing.id} />
            <UserFields user={editing} />
            <button className="button" type="submit">儲存</button>
          </form>
          {editing.id !== me?.id ? (
            <form action={deleteUserAction}>
              <input type="hidden" name="id" value={editing.id} />
              <button className="button pink" type="submit">刪除用戶</button>
            </form>
          ) : null}
        </section>
      ) : null}
      <section className="admin-section">
        <h2>新增用戶</h2>
        <form action={saveUserAction} className="user-form">
          <UserFields />
          <button className="button" type="submit">新增用戶</button>
        </form>
      </section>
    </>
  );
}
