import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { forcePasswordChangeAction, logoutAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const user = await currentUser();
  if (!user) redirect("/login/?next=/change-password/");
  if (user.role !== "admin") redirect("/");
  const error = typeof sp.error === "string" ? sp.error : "";
  return (
    <div className="admin" style={{ maxWidth: 560 }}>
      <div className="admin-bar">
        <strong>安全設定</strong>
        <form action={logoutAction}><button className="button" type="submit">登出</button></form>
      </div>
      <h1>必須更改預設密碼</h1>
      <p className="notice">正式環境唔可以繼續使用預設管理員密碼。請設定新密碼後再使用後台，更改後需要用新密碼重新登入。</p>
      {error ? <p className="error">{error}</p> : null}
      <form action={forcePasswordChangeAction} className="user-form">
        <div className="field">
          <label htmlFor="password">新密碼（最少 8 個字）</label>
          <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
        </div>
        <div className="field">
          <label htmlFor="again">再輸入一次</label>
          <input id="again" name="again" type="password" required minLength={8} autoComplete="new-password" />
        </div>
        <button className="button" type="submit">更新密碼</button>
      </form>
    </div>
  );
}
