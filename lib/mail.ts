import nodemailer from "nodemailer";

export function mailConfigured() {
  return !!(process.env.RESEND_API_KEY || (process.env.SMTP_HOST && process.env.MAIL_FROM));
}

export async function sendMail({ to, subject, text, html }: { to: string; subject: string; text: string; html?: string }) {
  if (!mailConfigured() || !to) return false;
  const from = process.env.MAIL_FROM || "no-reply@localhost";
  if (process.env.RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text, html: html || undefined }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`Resend error ${res.status}`);
    return true;
  }
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined,
  });
  await transport.sendMail({ from, to, subject, text, html: html || undefined });
  return true;
}

export function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://aaronwai.com").replace(/\/$/, "");
}
