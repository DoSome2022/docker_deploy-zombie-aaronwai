import crypto from "node:crypto";

export function stripeConfigured() {
  return !!process.env.STRIPE_SECRET_KEY;
}

export async function createStripeCheckout({
  membershipId,
  planName,
  price,
  userEmail,
  successUrl,
  cancelUrl,
}: {
  membershipId: string;
  planName: string;
  price: number;
  userEmail?: string | null;
  successUrl: string;
  cancelUrl: string;
}) {
  const currency = (process.env.STRIPE_CURRENCY || "hkd").toLowerCase();
  const params = new URLSearchParams();
  params.set("mode", "payment");
  params.set("line_items[0][quantity]", "1");
  params.set("line_items[0][price_data][currency]", currency);
  params.set("line_items[0][price_data][unit_amount]", String(Math.round(price * 100)));
  params.set("line_items[0][price_data][product_data][name]", planName);
  params.set("success_url", successUrl);
  params.set("cancel_url", cancelUrl);
  params.set("client_reference_id", membershipId);
  params.set("metadata[membership_id]", membershipId);
  if (userEmail) params.set("customer_email", userEmail);
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
    signal: AbortSignal.timeout(15000),
  });
  const data = (await res.json()) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !data.url || !data.id) {
    throw new Error(data.error?.message || `Stripe error ${res.status}`);
  }
  return { id: data.id, url: data.url };
}

export function verifyStripeSignature(payload: string, header: string, secret: string) {
  if (!payload || !header || !secret) return false;
  const parts = header.split(",").map((part) => part.split("="));
  const timestamp = parts.find(([key]) => key === "t")?.[1];
  const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value).filter(Boolean);
  if (!timestamp || !signatures.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  return signatures.some((signature) => {
    const left = Buffer.from(signature);
    const right = Buffer.from(expected);
    return left.length === right.length && crypto.timingSafeEqual(left, right);
  });
}
