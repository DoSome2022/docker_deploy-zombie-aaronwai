import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { logoutAction } from "@/lib/actions";
import { usesDefaultAdminPassword } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login/?next=/admin/");
  if (user.role !== "admin") redirect("/");
  if (process.env.NODE_ENV === "production" && (await usesDefaultAdminPassword())) {
    redirect("/change-password/?next=/admin/");
  }
  return (
    <div className="admin">
      <div className="admin-bar">
        <strong>Aaron 世界 管理</strong>
        <nav>
          <a href="/admin/">總覽</a> · <a href="/admin/edit/">新文章</a> · <a href="/admin/taxonomies/">分類／標籤</a> ·{" "}
          <a href="/admin/media/">媒體</a> · <a href="/admin/comments/">留言</a> · <a href="/admin/users/">用戶</a> ·{" "}
          <a href="/admin/widgets/">Widget</a> · <a href="/admin/menus/">選單</a> · <a href="/admin/settings/">設定</a> ·{" "}
          <a href="/admin/audit/">審計</a> · <a href="/">看網站</a>
        </nav>
        <form action={logoutAction}><button className="button" type="submit">登出</button></form>
      </div>
      {children}
    </div>
  );
}
