import { saveMenusAction } from "@/lib/actions";
import { getFooterMenu, getNavMenu, menuToText } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

export default async function MenusPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : "";
  const saved = sp.saved === "1";
  const navText = menuToText(await getNavMenu());
  const footerText = menuToText(await getFooterMenu());
  return (
    <>
      <h1>選單</h1>
      {saved ? <p className="ok">已儲存。</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <p className="meta">每行一個項目，格式：<code>標籤 | 連結</code>。子項目只需在前面加兩個空格；項目次序就係前台顯示次序。</p>
      <form action={saveMenusAction} className="user-form">
        <div className="field">
          <label>主選單（Header）</label>
          <textarea name="navMenu" rows={22} defaultValue={navText} className="rich-source" style={{ display: "block", minHeight: 320 }} />
        </div>
        <div className="field">
          <label>頁尾選單</label>
          <textarea name="footerMenu" rows={6} defaultValue={footerText} className="rich-source" style={{ display: "block", minHeight: 120 }} />
        </div>
        <button className="button" type="submit">儲存選單</button>
      </form>
    </>
  );
}
