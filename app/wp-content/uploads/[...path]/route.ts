import fs from "node:fs/promises";
import path from "node:path";
import { uploadsDir } from "@/lib/db.mjs";

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  pdf: "application/pdf",
  mp4: "video/mp4",
  webm: "video/webm",
};

function mimeFor(file: string) {
  const ext = file.split(".").pop()?.toLowerCase() || "";
  return TYPES[ext] || "application/octet-stream";
}

export async function GET(_request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path: parts } = await context.params;
  if (
    !parts?.length ||
    parts.some((part) => !part || part === "." || part === ".." || part.includes("/") || part.includes("\\"))
  ) {
    return new Response("Bad path", { status: 400 });
  }
  const rel = parts.join("/");
  const local = path.resolve(uploadsDir, rel);
  if (!local.startsWith(path.resolve(uploadsDir) + path.sep)) {
    return new Response("Bad path", { status: 400 });
  }

  let bytes: Uint8Array;
  let type = mimeFor(rel);
  try {
    bytes = new Uint8Array(await fs.readFile(local));
  } catch {
    const target = `https://aaronwai.com/wp-content/uploads/${parts.map(encodeURIComponent).join("/")}`;
    try {
      const res = await fetch(target, { redirect: "follow", signal: AbortSignal.timeout(8000) });
      if (!res.ok) return Response.redirect(target, 302);
      type = res.headers.get("content-type") || type;
      const buffer = Buffer.from(await res.arrayBuffer());
      bytes = new Uint8Array(buffer);
      try {
        await fs.mkdir(path.dirname(local), { recursive: true });
        await fs.writeFile(local, buffer);
      } catch {
        /* serve from memory if the cache write fails */
      }
    } catch {
      return Response.redirect(target, 302);
    }
  }

  const headers: Record<string, string> = {
    "Content-Type": type,
    "Content-Length": String(bytes.byteLength),
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };
  if (rel.toLowerCase().endsWith(".pdf") || type === "application/pdf") {
    headers["Content-Disposition"] = `attachment; filename="${path.basename(rel).replace(/["\\r\\n]/g, "")}"`;
  }
  return new Response(bytes as unknown as BodyInit, { headers });
}
