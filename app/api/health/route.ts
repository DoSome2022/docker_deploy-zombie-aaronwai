export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { pingDb } from "@/lib/db.mjs";
import { getRedis } from "@/lib/redis";

// 供 Docker healthcheck（wget）使用：
// DB down → 503；Redis down → 200 degraded（fail-open 設計，不視為故障）；皆 up → 200 ok
export async function GET() {
  let dbUp = true;
  try {
    await pingDb();
  } catch {
    dbUp = false;
  }

  if (!dbUp) {
    return Response.json({ status: "down", db: "down", redis: "unknown", timestamp: new Date().toISOString() }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const redis = await getRedis();
  if (!redis) {
    return Response.json({ status: "degraded", db: "up", redis: "down", timestamp: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    await redis.ping();
    return Response.json({ status: "ok", db: "up", redis: "up", timestamp: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "degraded", db: "up", redis: "down", timestamp: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  }
}
