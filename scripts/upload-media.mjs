// 把現有媒體上傳到 OSS（aaronwai/data/uploads/<rel> 佈局）。
// 冪等：已存在同 key 的物件會跳過（head 檢查），可中斷重跑。
// 用法：
//   npm run upload:media                # 上傳全部 data/uploads 檔案
//   npm run upload:media -- --dry-run   # 只列出會上傳甚麼，不真正上傳
// 需要 .env.local 的 OSS_* 五個變數。

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { uploadsDir } from "../lib/paths.mjs";
import { ossConfigured, ossPublicBase, putLocalFile } from "../lib/oss.mjs";

const OSS_PREFIX = String(process.env.OSS_KEY_PREFIX || "aaronwai/data/uploads").replace(/^\/+|\/+$/g, "");
const DRY_RUN = process.argv.includes("--dry-run");
const CONCURRENCY = 4;

function mimeFor(file) {
  const ext = file.split(".").pop()?.toLowerCase() || "";
  const TYPES = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
    avif: "image/avif", svg: "image/svg+xml", ico: "image/x-icon", pdf: "application/pdf",
    mp4: "video/mp4", m4v: "video/x-m4v", webm: "video/webm", mov: "video/quicktime",
    mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg",
  };
  return TYPES[ext] || "application/octet-stream";
}

function walk(dir, base = "") {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, rel));
    else if (entry.isFile()) out.push({ rel, full, bytes: fs.statSync(full).size });
  }
  return out;
}

async function main() {
  if (!fs.existsSync(uploadsDir)) {
    console.error("data/uploads 不存在。");
    process.exit(1);
  }

  const files = walk(uploadsDir).sort((a, b) => a.rel.localeCompare(b.rel));
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  console.log(`[oss] key 前綴: ${OSS_PREFIX}/`);
  console.log(`[oss] 檔案數: ${files.length}，總大小: ${(totalBytes / 1024 / 1024 / 1024).toFixed(2)} GB`);
  if (DRY_RUN) {
    console.log("[oss] --dry-run：不會上傳。前 10 個：");
    for (const f of files.slice(0, 10)) console.log(`  ${OSS_PREFIX}/${f.rel}`);
    console.log(`  …共 ${files.length} 個`);
    return;
  }

  if (!ossConfigured()) {
    console.error("OSS 未設定：請在 .env.local 填好 OSS_REGION / OSS_BUCKET / OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET / OSS_PUBLIC_URL。");
    process.exit(1);
  }
  console.log(`[oss] bucket 公開基底: ${ossPublicBase()}`);

  // 先做 head 檢查篩掉已存在的（冪等/可續傳）
  const { getClient } = await import("../lib/oss.mjs");
  const client = getClient();
  if (!client) {
    console.error("OSS client 建立失敗。");
    process.exit(1);
  }
  const toUpload = [];
  for (let i = 0; i < files.length; i += CONCURRENCY * 4) {
    const batch = files.slice(i, i + CONCURRENCY * 4);
    const results = await Promise.all(
      batch.map(async (f) => {
        const key = `${OSS_PREFIX}/${f.rel}`;
        try {
          await client.head(key);
          return null; // 已存在，跳過
        } catch (error) {
          if (error?.code === "NoSuchKey" || error?.status === 404) return f;
          console.error(`[oss] head 失敗 ${key}:`, error?.message || String(error));
          return null;
        }
      }),
    );
    toUpload.push(...results.filter(Boolean));
  }
  console.log(`[oss] 已存在 ${files.length - toUpload.length} 個，需上傳 ${toUpload.length} 個。`);
  if (!toUpload.length) {
    console.log("[oss] 全部已上傳，完成。");
    return;
  }

  let done = 0;
  let uploadedBytes = 0;
  for (let i = 0; i < toUpload.length; i += CONCURRENCY) {
    await Promise.all(
      toUpload.slice(i, i + CONCURRENCY).map(async (f) => {
        const key = `${OSS_PREFIX}/${f.rel}`;
        try {
          await putLocalFile(key, f.full, mimeFor(f.rel));
          done += 1;
          uploadedBytes += f.bytes;
          if (done % 20 === 0 || done === toUpload.length) {
            console.log(`[oss] 進度 ${done}/${toUpload.length}（${(uploadedBytes / 1024 / 1024 / 1024).toFixed(2)} GB 已上傳）`);
          }
        } catch (error) {
          console.error(`[oss] 上傳失敗 ${key}:`, error?.message || String(error));
          process.exitCode = 1;
        }
      }),
    );
  }
  console.log(`[oss] 完成：成功 ${done}/${toUpload.length}。`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("[oss] 失敗:", error.message);
    process.exit(1);
  });
}
