import { saveContentAction } from "@/lib/actions";
import { getById, listCategories, listMedia, listRevisions, listTags } from "@/lib/db.mjs";
import { RichEditor } from "@/components/rich-editor";
import { ImagePicker } from "@/components/image-picker";
import { Autosave } from "@/components/autosave";

export const dynamic = "force-dynamic";

export default async function EditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" ? sp.id : "";
  const error = typeof sp.error === "string" ? sp.error : "";
  const saved = sp.saved === "1";
  const content = id ? await getById(id) : null;
  if (id && !content) return <p>找不到這篇。</p>;
  const cats = await listCategories();
  const tags = await listTags();
  const media = await listMedia();
  const revisions = content ? await listRevisions(content.id) : [];
  const selectedCats = new Set((content?.categories || []).map((cat: { slug: string }) => cat.slug));
  const selectedTags = new Set((content?.tags || []).map((tag: { slug: string }) => tag.slug));
  const mediaOptions = media.map((item: { id: string; url: string; alt: string }) => ({ id: item.id, url: item.url, alt: item.alt || "" }));
  return (
    <>
      <h1>{content ? "編輯" : "新內容"}</h1>
      {saved ? <p className="ok">已儲存。</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {content ? (
        <p className="meta">
          <a href={`/admin/revisions/?id=${content.id}`}>修訂記錄（{revisions.length}）</a>
          {content.sticky ? " · 已置頂" : ""}
        </p>
      ) : null}
      <form action={saveContentAction} id="content-form">
        <input type="hidden" name="id" value={content?.id || ""} />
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
            <option value="private">private</option>
            <option value="trash">trash</option>
          </select>
        </div>
        <div className="field"><label>發布時間</label><input name="publishedLocal" defaultValue={content?.publishedLocal?.slice(0, 19) || ""} /></div>
        <div className="field"><label>摘要</label><textarea name="excerpt" rows={3} defaultValue={content?.excerpt || ""} /></div>
        <div className="field">
          <label>內文</label>
          <RichEditor defaultValue={content?.body || ""} />
        </div>
        <div className="field"><label>SEO 標題</label><input name="metaTitle" defaultValue={content?.metaTitle || ""} /></div>
        <div className="field"><label>SEO 描述</label><input name="metaDescription" defaultValue={content?.metaDescription || ""} /></div>
        <ImagePicker initial={content?.image || ""} media={mediaOptions} />
        <div className="field"><label>圖片替代文字（alt）</label><input name="imageAlt" defaultValue={content?.imageAlt || ""} /></div>
        <div className="field"><label>圖片說明</label><input name="imageCaption" defaultValue={content?.caption || ""} /></div>
        <div className="field">
          <label>留言</label>
          <select name="commentStatus" defaultValue={content?.commentStatus || "open"}>
            <option value="open">open</option>
            <option value="closed">closed</option>
          </select>
        </div>
        <label><input type="checkbox" name="membersOnly" value="1" defaultChecked={!!content?.membersOnly} /> 會員限定</label>{" "}
        <label><input type="checkbox" name="sticky" value="1" defaultChecked={!!content?.sticky} /> 置頂（sticky，會排喺熱門帖子最前）</label>
        <h2>分類</h2>
        <div className="checks">
          {cats.map((cat: { slug: string; name: string }) => (
            <label key={cat.slug}><input type="checkbox" name="categories" value={cat.slug} defaultChecked={selectedCats.has(cat.slug)} /> {cat.name}</label>
          ))}
        </div>
        <p className="meta"><a href="/admin/taxonomies/">管理分類</a></p>
        <h2>標籤</h2>
        <div className="checks">
          {tags.map((tag: { slug: string; name: string }) => (
            <label key={tag.slug}><input type="checkbox" name="tags" value={tag.slug} defaultChecked={selectedTags.has(tag.slug)} /> {tag.name}</label>
          ))}
          {tags.length ? null : <span className="meta">未有標籤。</span>}
        </div>
        <div className="field">
          <label>新增標籤（以逗號分隔）</label>
          <input name="newTags" placeholder="例如：AI, 教學, 香港" />
        </div>
        <p className="meta"><a href="/admin/taxonomies/#tag">管理標籤</a></p>
        <p>
          <button className="button" type="submit">儲存</button>
          <Autosave contentId={content?.id || ""} formId="content-form" />
        </p>
      </form>
      {content?.status === "publish" ? <p><a href={content.path}>查看</a></p> : content ? <p><a href={`${content.path}?preview=1`}>預覽</a></p> : null}
    </>
  );
}
