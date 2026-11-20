import crypto from "node:crypto";
import { recordPaymentEvent } from "@/lib/db.mjs";

export async function POST(request: Request) {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "payment provider not configured" }, { status: 503 });
  const raw = await request.text();
  const signature = request.headers.get("x-webhook-signature") || "";
  const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) {
    return Response.json({ error: "bad signature" }, { status: 401 });
  }
  const body = JSON.parse(raw) as { id?: string; status?: string; subscription_ref?: string };
  if (!body.id || !body.status) return Response.json({ error: "missing event id" }, { status: 400 });
  const result = recordPaymentEvent({
    provider: "manual",
    eventId: body.id,
    subscriptionRef: body.subscription_ref,
    status: body.status,
    payload: body,
  });
  return Response.json({ ok: true, duplicate: result.duplicate });
}
