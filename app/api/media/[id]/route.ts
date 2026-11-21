import { readFileSync } from "node:fs";
import path from "node:path";
import { currentUser } from "@/lib/auth";
import { getMedia, mediaRefs } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const media = getMedia(id);
  if (!media) return new Response("找不到", { status: 404 });
  const refs = mediaRefs(id);
  const user = await currentUser();
  const visible = refs.some((row: { status: string; members_only: number }) => row.status === "publish" && !row.members_only);
  if (!visible && user?.role !== "admin") return new Response("沒有權限", { status: 403 });
  if (typeof media.storage_key === "string" && media.storage_key.startsWith("http")) {
    return Response.redirect(media.storage_key, 302);
  }
  if (typeof media.storage_key !== "string" || !media.storage_key.startsWith("data/uploads/")) {
    return new Response("找不到檔案", { status: 404 });
  }
  const bytes = readFileSync(path.join(process.cwd(), media.storage_key));
  return new Response(bytes, {
    headers: {
      "Content-Type": media.mime_type || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
