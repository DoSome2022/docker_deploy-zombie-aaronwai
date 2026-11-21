import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { logoutAction } from "@/lib/actions";

export const dynamic = "force-dynamic";

const LINKS = [
  ["/admin/", "總覽"],
  ["/admin/posts/", "文章"],
  ["/admin/pages/", "頁面"],
  ["/admin/media/", "媒體"],
  ["/admin/taxonomies/?kind=category", "分類"],
  ["/admin/comments/", "留言"],
  ["/admin/users/", "使用者"],
  ["/admin/settings/", "設定"],
  ["/admin/inventory/", "盤點"],
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login/?next=/admin/");
  if (user.role !== "admin") {
    return (
      <div className="admin">
        <h1>403 你沒有管理權限</h1>
        <p>你而家係 {user.display_name}（{user.role || "沒有角色"}）。公開註冊只會建立訂閱者，唔會有管理權限。</p>
        <p><a href="/login/?next=/admin/">用管理員帳戶登入</a></p>
        <form action={logoutAction}><button className="button" type="submit">登出</button></form>
      </div>
    );
  }
  return (
    <div className="admin">
      <div className="admin-bar">
        <strong>Aaron 世界 管理</strong>
        <span>{user.display_name}</span>
        <form action={logoutAction}><button className="button" type="submit">登出</button></form>
      </div>
      <nav className="admin-nav">
        {LINKS.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
        <a href="/admin/edit/">新內容</a>
        <a href="/">看網站</a>
      </nav>
      {children}
    </div>
  );
}
