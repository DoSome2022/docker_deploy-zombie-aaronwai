import crypto from "node:crypto";
import { recordPaymentEvent, setMembershipProviderRef } from "@/lib/db.mjs";
import { stripeConfigured, verifyStripeSignature } from "@/lib/stripe";

export async function POST(request: Request) {
  const raw = await request.text();
  const stripeSignature = request.headers.get("stripe-signature");

  if (stripeConfigured() && stripeSignature) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) return Response.json({ error: "stripe webhook secret not configured" }, { status: 503 });
    if (!verifyStripeSignature(raw, stripeSignature, secret)) {
      return Response.json({ error: "bad stripe signature" }, { status: 401 });
    }
    let event: { id?: string; type?: string; data?: { object?: Record<string, unknown> } };
    try {
      event = JSON.parse(raw);
    } catch {
      return Response.json({ error: "bad json" }, { status: 400 });
    }
    const object = event.data?.object || {};
    const sessionId = typeof object.id === "string" ? object.id : null;
    const metadata = (object.metadata as Record<string, unknown> | undefined) || {};
    const membershipId = typeof metadata.membership_id === "string" ? metadata.membership_id : typeof object.client_reference_id === "string" ? object.client_reference_id : null;

    if (event.type === "checkout.session.completed" && sessionId) {
      if (membershipId) await setMembershipProviderRef(membershipId, sessionId);
      await recordPaymentEvent({
        provider: "stripe",
        eventId: event.id || `stripe:${sessionId}`,
        subscriptionRef: sessionId,
        status: typeof object.payment_status === "string" && object.payment_status !== "paid" ? "pending" : "active",
        payload: event,
      });
      return Response.json({ ok: true });
    }
    if ((event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") && sessionId) {
      await recordPaymentEvent({
        provider: "stripe",
        eventId: event.id || `${event.type}:${sessionId}`,
        subscriptionRef: sessionId,
        status: "canceled",
        payload: event,
      });
      return Response.json({ ok: true });
    }
    return Response.json({ ok: true, ignored: true });
  }

  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "payment provider not configured" }, { status: 503 });
  const signature = request.headers.get("x-webhook-signature") || "";
  const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) {
    return Response.json({ error: "bad signature" }, { status: 401 });
  }
  const body = JSON.parse(raw) as { id?: string; status?: string; subscription_ref?: string };
  if (!body.id || !body.status) return Response.json({ error: "missing event id" }, { status: 400 });
  const result = await recordPaymentEvent({
    provider: "manual",
    eventId: body.id,
    subscriptionRef: body.subscription_ref,
    status: body.status,
    payload: body,
  });
  return Response.json({ ok: true, duplicate: result.duplicate });
}
