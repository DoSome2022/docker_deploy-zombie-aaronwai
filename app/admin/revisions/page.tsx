import { restoreRevisionAction } from "@/lib/actions";
import { getById, listRevisions } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

function noteLabel(note: string | null) {
  if (!note) return "";
  if (note === "autosave") return "自動儲存";
  if (note === "create") return "建立";
  if (note === "save") return "儲存";
  if (note === "initial") return "初始版本";
  if (note === "before-update") return "更新前";
  if (note.startsWith("restore:")) return "還原";
  return note;
}

export default async function RevisionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" ? sp.id : "";
  const error = typeof sp.error === "string" ? sp.error : "";
  const content = id ? await getById(id) : null;
  if (!content) return <p className="notice">找不到文章。<a href="/admin/">返回</a></p>;
  const revisions = (await listRevisions(id)) as { id: string; title: string; excerpt: string; status: string; note: string | null; created_at: string }[];
  return (
    <>
      <h1>修訂記錄：{content.title}</h1>
      {error ? <p className="error">{error}</p> : null}
      <p className="meta"><a href={`/admin/edit/?id=${content.id}`}>返回編輯</a></p>
      <div className="taxo-list">
        {revisions.map((revision) => (
          <div className="taxo-item" key={revision.id}>
            <div>
              <strong>{noteLabel(revision.note)}</strong> · {revision.created_at.replace("T", " ").slice(0, 19)} UTC · {revision.status}
            </div>
            <div><b>{revision.title}</b></div>
            {revision.excerpt ? <div className="meta">{revision.excerpt}</div> : null}
            <form action={restoreRevisionAction}>
              <input type="hidden" name="revisionId" value={revision.id} />
              <input type="hidden" name="contentId" value={content.id} />
              <button className="button" type="submit">還原到這個版本</button>
            </form>
          </div>
        ))}
        {revisions.length ? null : <p className="notice">未有修訂記錄。</p>}
      </div>
    </>
  );
}
