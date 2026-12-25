import { deleteTaxonomyAction, saveTaxonomyAction } from "@/lib/actions";
import { listCategories, listTags } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

type Item = { id: string; slug: string; name: string; description?: string; color?: string; count: number };

function TaxonomySection({
  kind,
  title,
  items,
  withColor,
}: {
  kind: "category" | "tag";
  title: string;
  items: Item[];
  withColor?: boolean;
}) {
  return (
    <section id={kind} className="admin-section">
      <h1>{title}</h1>
      <div className="taxo-list">
        {items.map((item) => (
          <div className="taxo-item" key={item.id}>
            <form action={saveTaxonomyAction} className="taxo-form">
              <input type="hidden" name="id" value={item.id} />
              <input type="hidden" name="kind" value={kind} />
              <div className="field"><label>名稱</label><input name="name" required defaultValue={item.name} /></div>
              <div className="field"><label>Slug</label><input name="slug" required defaultValue={item.slug} /></div>
              <div className="field"><label>描述</label><textarea name="description" rows={2} defaultValue={item.description || ""} /></div>
              {withColor ? (
                <div className="field"><label>顏色</label><input name="color" defaultValue={item.color || "#FF486A"} /></div>
              ) : null}
              <p className="meta">已發布文章：{item.count}</p>
              <button className="button" type="submit">更新</button>
            </form>
            <form action={deleteTaxonomyAction} className="taxo-delete">
              <input type="hidden" name="id" value={item.id} />
              <input type="hidden" name="kind" value={kind} />
              <button className="button pink" type="submit">刪除</button>
            </form>
          </div>
        ))}
        {items.length ? null : <p className="notice">未有項目。</p>}
      </div>
      <h2>新增{kind === "category" ? "分類" : "標籤"}</h2>
      <form action={saveTaxonomyAction} className="taxo-form">
        <input type="hidden" name="kind" value={kind} />
        <div className="field"><label>名稱</label><input name="name" required /></div>
        <div className="field"><label>Slug</label><input name="slug" required placeholder="例如：technology" /></div>
        <div className="field"><label>描述</label><textarea name="description" rows={2} /></div>
        {withColor ? <div className="field"><label>顏色</label><input name="color" defaultValue="#FF486A" /></div> : null}
        <button className="button" type="submit">新增</button>
      </form>
    </section>
  );
}

export default async function TaxonomiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : "";
  const saved = sp.saved === "1";
  const deleted = sp.deleted === "1";
  const categories = (await listCategories()) as Item[];
  const tags = (await listTags()) as Item[];
  return (
    <>
      {saved ? <p className="ok">已儲存。</p> : null}
      {deleted ? <p className="ok">已刪除。</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <TaxonomySection kind="category" title="分類" items={categories} withColor />
      <TaxonomySection kind="tag" title="標籤" items={tags} />
    </>
  );
}
