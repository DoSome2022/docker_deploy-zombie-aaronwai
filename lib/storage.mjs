import fs from "node:fs";
import path from "node:path";
import { uploadsDir } from "./paths.mjs";
import { ossConfigured, ossPublicBase, putObject, putLocalFile, deleteObject } from "./oss.mjs";

// 媒體儲存抽象：OSS 設定時上傳 OSS（object key 固定 aaronwai/data/uploads/<rel>，
// 可用 OSS_KEY_PREFIX 覆寫）；未設定時寫本地 data/uploads（開發模式）。
// 所有 rel 必須正規化且不得含 .. / 絕對路徑。

const OSS_PREFIX = String(process.env.OSS_KEY_PREFIX || "aaronwai/data/uploads").replace(/^\/+|\/+$/g, "");

export function storageMode() {
  return ossConfigured() ? "oss" : "local";
}

function normalizeRel(rel) {
  const value = String(rel || "").replace(/^\/+/, "").replace(/\\/g, "/");
  if (!value || value.startsWith("/") || value.split("/").includes("..")) {
    throw new Error("invalid upload path");
  }
  return value;
}

export function putUpload(rel, buffer, contentType) {
  const safe = normalizeRel(rel);
  if (ossConfigured()) {
    return putObject(`${OSS_PREFIX}/${safe}`, buffer, contentType);
  }
  const local = path.resolve(uploadsDir, safe);
  if (!local.startsWith(path.resolve(uploadsDir) + path.sep)) throw new Error("invalid upload path");
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.writeFileSync(local, buffer);
}

/** importer 用：把已存在的本地檔案上傳 OSS（local 模式 no-op，檔案本來就在 data/uploads）。 */
export function uploadExistingFile(rel, contentType) {
  const safe = normalizeRel(rel);
  if (!ossConfigured()) return Promise.resolve();
  const local = path.resolve(uploadsDir, safe);
  if (!fs.existsSync(local)) return Promise.resolve();
  return putLocalFile(`${OSS_PREFIX}/${safe}`, local, contentType);
}

export function deleteUpload(rel) {
  const safe = normalizeRel(rel);
  if (ossConfigured()) {
    return deleteObject(`${OSS_PREFIX}/${safe}`);
  }
  const local = path.resolve(uploadsDir, safe);
  if (!local.startsWith(path.resolve(uploadsDir) + path.sep)) return Promise.resolve();
  fs.rmSync(local, { force: true });
}

export function publicUploadUrl(rel) {
  if (!ossConfigured()) return null;
  const safe = normalizeRel(rel);
  const encoded = safe.split("/").map((seg) => encodeURIComponent(seg)).join("/");
  return `${ossPublicBase()}/${OSS_PREFIX}/${encoded}`;
}
