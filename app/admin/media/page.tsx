import { deleteMediaAction, updateMediaAction, uploadMediaAction } from "@/lib/actions";
import { listMedia } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

type MediaRow = {
  id: string;
  original_path: string | null;
  storage_key: string | null;
  mime_type: string | null;
  bytes: number | null;
  width: number | null;
  height: number | null;
  alt: string;
  caption: string;
  url: string;
  uses: number;
};

function sizeLabel(bytes: number | null) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default async function MediaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : "";
  const saved = sp.saved === "1";
  const deleted = sp.deleted === "1";
  const media = (await listMedia()) as MediaRow[];
  return (
    <>
      <h1>媒體庫</h1>
      {saved ? <p className="ok">已儲存。</p> : null}
      {deleted ? <p className="ok">已刪除。</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <section className="admin-section">
        <h2>上載檔案</h2>
        <p className="meta">支援 JPG、PNG、GIF、WebP、AVIF、PDF；單一檔案上限 10MB。上載後網址係 /wp-content/uploads/...，由本機儲存直接提供。</p>
        <form action={uploadMediaAction} className="upload-form">
          <div className="field"><label>檔案</label><input type="file" name="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif,application/pdf" required /></div>
          <div className="field"><label>替代文字（alt）</label><input name="alt" /></div>
          <div className="field"><label>說明</label><input name="caption" /></div>
          <button className="button" type="submit">上載</button>
        </form>
      </section>
      <section className="admin-section">
        <h2>所有媒體（{media.length}）</h2>
        <div className="media-list">
          {media.map((item) => (
            <div className="media-item" key={item.id}>
              {item.mime_type?.startsWith("image/") && !item.mime_type?.includes("svg") ? (
                <a href={item.url} target="_blank" rel="noreferrer" className="media-thumb">
                  <img src={item.url} alt={item.alt} loading="lazy" />
                </a>
              ) : (
                <div className="media-thumb media-file">{(item.mime_type || "file").split("/")[1] || "file"}</div>
              )}
              <div className="media-info">
                <p className="meta">
                  <code>{item.url}</code>
                </p>
                <p className="meta">
                  {sizeLabel(item.bytes)}
                  {item.width && item.height ? ` · ${item.width}×${item.height}` : ""}
                  {` · 用於 ${item.uses} 篇文章`}
                </p>
                <form action={updateMediaAction}>
                  <input type="hidden" name="id" value={item.id} />
                  <div className="field"><label>alt</label><input name="alt" defaultValue={item.alt} /></div>
                  <div className="field"><label>說明</label><input name="caption" defaultValue={item.caption} /></div>
                  <button className="button" type="submit">儲存</button>
                </form>
                <form action={deleteMediaAction}>
                  <input type="hidden" name="id" value={item.id} />
                  <button className="button pink" type="submit">刪除</button>
                </form>
              </div>
            </div>
          ))}
          {media.length ? null : <p className="notice">未有媒體。</p>}
        </div>
      </section>
    </>
  );
}
