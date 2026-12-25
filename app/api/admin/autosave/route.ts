import { currentUser } from "@/lib/auth";
import { saveAutosave } from "@/lib/db.mjs";

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user || user.role !== "admin") return Response.json({ error: "unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  try {
    const result = await saveAutosave(body, user.id);
    if (!result) return Response.json({ skipped: true });
    return Response.json({ saved_at: result.created_at, unchanged: !!result.unchanged });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "error" }, { status: 400 });
  }
}
