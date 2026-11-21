import { saveContentAction } from "@/lib/actions";
import { DirtyForm } from "@/components/dirty-form";
import { getById, listCategories } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

export default async function EditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" ? sp.id : "";
  const error = typeof sp.error === "string" ? sp.error : "";
  const saved = sp.saved === "1";
  const content = id ? getById(id) : null;
  if (id && !content) return <p>找不到這篇。</p>;
  const cats = listCategories();
  const selected = new Set((content?.categories || []).map((cat: { slug: string }) => cat.slug));
  return (
    <>
      <h1>{content ? "編輯" : "新內容"}</h1>
      {saved && content?.status !== "publish" ? <p className="notice">已儲存，狀態係 {content?.status}。看網站只列出 publish。管理員預覽：<a href={`${content?.path}?preview=1`}>{content?.path}?preview=1</a></p> : null}
      {saved && content?.status === "publish" ? <p className="ok">已公開：<a href={content.path}>{content.path}</a>。首頁格仔排除科技、Uncategorized、實戰同會員文；slider 先至係最新 6 篇。</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <DirtyForm action={saveContentAction}>
        <input type="hidden" name="id" value={content?.id || ""} />
        <input type="hidden" name="updatedAt" value={content?.updatedAt || ""} />
        <div className="field"><label>標題</label><input name="title" required defaultValue={content?.title || ""} /></div>
        <div className="field"><label>Slug</label><input name="slug" required defaultValue={content?.slug || ""} /></div>
        <div className="field"><label>公開路徑</label><input name="publicPath" required defaultValue={content?.path || "/"} /></div>
        <div className="field">
          <label>類型</label>
          <select name="type" defaultValue={content?.type || "post"}>
            <option value="post">post</option>
            <option value="page">page</option>
          </select>
        </div>
        <div className="field">
          <label>狀態</label>
          <select name="status" defaultValue={content?.status || "draft"}>
            <option value="publish">publish</option>
            <option value="draft">draft</option>
            <option value="future">future</option>
            <option value="trash">trash</option>
          </select>
        </div>
        <div className="field"><label>發布時間</label><input name="publishedLocal" defaultValue={content?.publishedLocal?.slice(0, 19) || ""} /></div>
        <div className="field"><label>摘要</label><textarea name="excerpt" rows={3} defaultValue={content?.excerpt || ""} /></div>
        <div className="field"><label>HTML 內文</label><textarea name="body" rows={16} defaultValue={content?.body || ""} /></div>
        <div className="field"><label>SEO 標題</label><input name="metaTitle" defaultValue={content?.metaTitle || ""} /></div>
        <div className="field"><label>SEO 描述</label><input name="metaDescription" defaultValue={content?.metaDescription || ""} /></div>
        <div className="field"><label>圖片 URL</label><input name="image" defaultValue={content?.image || ""} /></div>
        <div className="field">
          <label>留言</label>
          <select name="commentStatus" defaultValue={content?.commentStatus || "open"}>
            <option value="open">open</option>
            <option value="closed">closed</option>
          </select>
        </div>
        <label><input type="checkbox" name="membersOnly" value="1" defaultChecked={!!content?.membersOnly} /> 會員限定</label>
        <div className="checks">
          {cats.map((cat: { slug: string; name: string }) => (
            <label key={cat.slug}><input type="checkbox" name="categories" value={cat.slug} defaultChecked={selected.has(cat.slug)} /> {cat.name}</label>
          ))}
        </div>
        <p><button className="button" type="submit">儲存</button></p>
      </DirtyForm>
      {content?.status === "publish" ? <p><a href={content.path}>查看</a></p> : content ? <p><a href={`${content.path}?preview=1`}>預覽</a></p> : null}
    </>
  );
}
