export function decodeEntities(value) {
  if (!value) return "";
  return value
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

export function stripTags(html) {
  return decodeEntities(String(html || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

export function excerptText(html, max = 140) {
  const text = stripTags(html);
  if (text.length <= max) return text;
  return `${text.slice(0, max).trim()}…`;
}

export function formatDate(local) {
  if (!local) return "";
  const [y, m, d] = local.slice(0, 10).split("-");
  if (!y || !m || !d) return local;
  return `${Number(d)} ${Number(m)} 月, ${y}`;
}

export function monthLabel(ym) {
  const [y, m] = ym.split("-");
  return `${y} 年 ${Number(m)} 月`;
}

export function readMinutes(html) {
  const text = stripTags(html);
  const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
  const words = text.replace(/[\u3400-\u9fff]/g, " ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(cjk / 400 + words / 220));
}

export function publicPathFromLink(link) {
  const u = new URL(link);
  let p = decodeURIComponent(u.pathname);
  if (!p.startsWith("/")) p = `/${p}`;
  if (!p.endsWith("/")) p = `${p}/`;
  return p;
}

export function slugify(input) {
  return String(input || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[/?#\\]+/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

const IFRAME_HOSTS = new Set(["www.youtube.com", "www.youtube-nocookie.com", "player.vimeo.com", "www.google.com"]);

function keepIframe(tag) {
  const src = tag.match(/\ssrc\s*=\s*["']([^"']+)["']/i)?.[1] || tag.match(/\sdata-src\s*=\s*["']([^"']+)["']/i)?.[1] || "";
  try {
    const host = new URL(src).host;
    if (!IFRAME_HOSTS.has(host)) return "";
  } catch {
    return "";
  }
  const safeSrc = src.replace(/"/g, "&quot;");
  return `<iframe src="${safeSrc}" loading="lazy" referrerpolicy="no-referrer" allowfullscreen title="embed"></iframe>`;
}

export function siteBase() {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://aaronwai.com").replace(/\/$/, "");
}

export function encodeCanonicalPath(pathname) {
  return String(pathname || "/")
    .split("/")
    .map((segment) => encodeURIComponent(segment).replace(/%[0-9A-F]{2}/g, (match) => match.toLowerCase()))
    .join("/");
}

export function assetUrl(url) {
  if (!url) return url;
  const match = String(url).match(/^https?:\/\/(?:www\.)?aaronwai\.com(\/wp-content\/uploads\/.*)$/i);
  return match ? match[1] : url;
}

export function rewriteLinks(html) {
  return String(html || "")
    .replace(/https?:\/\/(?:www\.)?aaronwai\.com(\/wp-content\/uploads\/[^"'<\s)]*)/gi, "$1")
    .replace(/https?:\/\/(?:www\.)?aaronwai\.com(\/(?!wp-content\/)[^"'<\s]*)/gi, "$1");
}

export function sanitizeHtml(html) {
  let out = rewriteLinks(html);
  out = out.replace(/<!--[\s\S]*?-->/g, "");
  out = out.replace(/<script[\s\S]*?<\/script>/gi, "");
  out = out.replace(/<style[\s\S]*?<\/style>/gi, "");
  out = out.replace(/<(iframe|object|embed|form|input|button|textarea|select|link|meta|base)\b[\s\S]*?<\/\1>/gi, (m) =>
    m.toLowerCase().startsWith("<iframe") ? keepIframe(m) : "",
  );
  out = out.replace(/<(iframe|object|embed|form|input|button|textarea|select|link|meta|base)\b[^>]*\/?>/gi, (m) =>
    m.toLowerCase().startsWith("<iframe") ? keepIframe(m) : "",
  );
  out = out.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(/\s(href|src)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, "");
  out = out.replace(/\s(href|src)\s*=\s*(['"])\s*data:text\/html[\s\S]*?\2/gi, "");
  return out;
}

export function loneShortcode(html) {
  const m = String(html || "").trim().match(/^\[([a-z0-9_]+)\]$/i);
  return m ? m[1] : null;
}

export function membersOnly(html) {
  const text = String(html || "");
  return /pmpro_content_message/i.test(text) || /Membership Required/i.test(text) || /must be a (?:Newsletter )?member to access/i.test(text);
}

export function safeNext(next) {
  if (!next || typeof next !== "string") return "/";
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  return next;
}
