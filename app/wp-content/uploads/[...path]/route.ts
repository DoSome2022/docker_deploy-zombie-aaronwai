import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { uploadsDir } from "@/lib/paths.mjs";
import { publicUploadUrl } from "@/lib/storage.mjs";

export const runtime = "nodejs";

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
  m4v: "video/x-m4v",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
};

function mimeFor(file: string) {
  const ext = file.split(".").pop()?.toLowerCase() || "";
  return TYPES[ext] || "application/octet-stream";
}

function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, startRaw, endRaw] = match;
  if (!startRaw && !endRaw) return null;
  const start = startRaw ? Number(startRaw) : size - Number(endRaw);
  const end = endRaw ? Math.min(Number(endRaw), size - 1) : size - 1;
  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) return null;
  return { start, end };
}

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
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

  let stat: fs.Stats;
  try {
    stat = await fsPromises.stat(local);
    if (!stat.isFile()) throw new Error("not a file");
  } catch {
    // 本地沒有 → OSS 設定時 302 到 OSS/CDN；否則 302 到舊站（無狀態部署的兜底）
    const ossUrl = publicUploadUrl(rel);
    const target = ossUrl || `https://aaronwai.com/wp-content/uploads/${parts.map(encodeURIComponent).join("/")}`;
    return Response.redirect(target, 302);
  }

  const type = mimeFor(rel);
  const rangeHeader = request.headers.get("range");
  const range = parseRange(rangeHeader, stat.size);
  if (rangeHeader && !range) {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${stat.size}`, "Accept-Ranges": "bytes" },
    });
  }
  const headers: Record<string, string> = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };
  if (rel.toLowerCase().endsWith(".pdf") || type === "application/pdf") {
    headers["Content-Disposition"] = `attachment; filename="${path.basename(rel).replace(/["\\r\\n]/g, "")}"`;
  }

  if (range) {
    headers["Content-Range"] = `bytes ${range.start}-${range.end}/${stat.size}`;
    headers["Content-Length"] = String(range.end - range.start + 1);
    const stream = fs.createReadStream(local, { start: range.start, end: range.end });
    return new Response(ReadableStreamFrom(stream) as unknown as BodyInit, { status: 206, headers });
  }

  headers["Content-Length"] = String(stat.size);
  const stream = fs.createReadStream(local);
  return new Response(ReadableStreamFrom(stream) as unknown as BodyInit, { status: 200, headers });
}

// Node ReadStream → Web ReadableStream（避免把整個檔案讀入記憶體）
function ReadableStreamFrom(stream: fs.ReadStream) {
  return new ReadableStream({
    start(controller) {
      stream.on("data", (chunk) => controller.enqueue(chunk));
      stream.on("end", () => controller.close());
      stream.on("error", (error) => controller.error(error));
    },
    cancel() {
      stream.destroy();
    },
  });
}
