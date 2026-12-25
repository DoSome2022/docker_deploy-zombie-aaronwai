import OSS from "ali-oss";

// 阿里雲 OSS 整合（可選）。五個 OSS_* 環境變數全有才算啟用。
// 公開讀取靠 bucket policy / CDN，不在程式內設物件 ACL。

function env(name) {
  return (process.env[name] || "").trim();
}

export function ossConfigured() {
  return !!(env("OSS_REGION") && env("OSS_BUCKET") && env("OSS_ACCESS_KEY_ID") && env("OSS_ACCESS_KEY_SECRET") && env("OSS_PUBLIC_URL"));
}

export function getClient() {
  if (!ossConfigured()) return null;
  const slot = globalThis;
  if (!slot.__awOss) {
    const client = new OSS({
      region: env("OSS_REGION"),
      accessKeyId: env("OSS_ACCESS_KEY_ID"),
      accessKeySecret: env("OSS_ACCESS_KEY_SECRET"),
      bucket: env("OSS_BUCKET"),
    });
    slot.__awOss = { client };
  }
  return slot.__awOss.client;
}

export function ossPublicBase() {
  return env("OSS_PUBLIC_URL").replace(/\/+$/, "");
}

export async function putObject(key, body, contentType) {
  const client = getClient();
  if (!client) throw new Error("OSS not configured");
  return client.put(key, body, { headers: contentType ? { "Content-Type": contentType } : undefined });
}

/** 大檔用 multipart（本地檔案路徑）。 */
export async function putLocalFile(key, localPath, contentType) {
  const client = getClient();
  if (!client) throw new Error("OSS not configured");
  return client.multipartUpload(key, localPath, {
    headers: contentType ? { "Content-Type": contentType } : undefined,
  });
}

export async function deleteObject(key) {
  const client = getClient();
  if (!client) return;
  await client.delete(key).catch((error) => {
    console.error("[oss] delete failed:", error?.message || String(error));
  });
}
