import { currentUser } from "@/lib/auth";
import { exportSnapshot } from "@/lib/db.mjs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user || user.role !== "admin") {
    return Response.redirect(new URL("/login/?next=/admin/export/", request.url), 303);
  }
  const body = JSON.stringify(exportSnapshot(user.id), null, 2);
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": "attachment; filename=aaronwai-export.json",
      "Cache-Control": "no-store",
    },
  });
}
