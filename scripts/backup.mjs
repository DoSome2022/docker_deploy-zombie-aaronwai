import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { uploadsDir } from "../lib/paths.mjs";
import { ossConfigured } from "../lib/oss.mjs";

// PostgreSQL 備份：pg_dump --format=custom + uploads 複製（local 模式）。
// OSS 模式不複製 uploads（媒體備份靠 bucket 版本/lifecycle/跨區複製）。
// 還原：pg_restore --no-owner --clean -d <db> <dump>

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backupRoot = path.resolve(root, process.env.BACKUP_DIR || "backups");
const keep = Math.max(1, Number(process.env.BACKUP_KEEP || 7));

function parseUrl(raw) {
  if (!raw) throw new Error("DATABASE_URL is required");
  const url = new URL(raw);
  return {
    host: url.hostname,
    port: url.port || "5432",
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    db: url.pathname.replace(/^\//, "") || "postgres",
  };
}

async function dumpDatabase(targetDir) {
  const parsed = parseUrl(process.env.DATABASE_URL);
  const dumpFile = path.join(targetDir, "database.dump");
  const env = { ...process.env, PGPASSWORD: parsed.password };

  const local = spawnSync("pg_dump", ["--version"], { stdio: "ignore" });
  if (!local.error) {
    const result = spawnSync(
      "pg_dump",
      ["--format=custom", "--no-owner", "--no-privileges", "-h", parsed.host, "-p", parsed.port, "-U", parsed.user, "-d", parsed.db, "-f", dumpFile],
      { env, stdio: ["ignore", "inherit", "inherit"] },
    );
    if (result.status !== 0) throw new Error(`pg_dump failed (exit ${result.status})`);
    return dumpFile;
  }

  // 本機無 pg_dump：僅限 localhost 目標，經 docker compose 容器執行
  if (!["127.0.0.1", "localhost"].includes(parsed.host)) {
    throw new Error("本機沒有 pg_dump 且 DATABASE_URL 非 localhost；請安裝與伺服器版本相符的 pg_dump");
  }
  const out = fs.openSync(dumpFile, "w");
  const result = spawnSync(
    "docker",
    ["compose", "exec", "-T", "postgres", "pg_dump", "--format=custom", "--no-owner", "--no-privileges", "-U", parsed.user, "-d", parsed.db],
    { stdio: ["ignore", out, "inherit"], env },
  );
  fs.closeSync(out);
  if (result.status !== 0) throw new Error(`docker pg_dump failed (exit ${result.status})`);
  return dumpFile;
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const targetDir = path.join(backupRoot, `backup-${stamp}`);
fs.mkdirSync(targetDir, { recursive: true });

const databaseBytes = fs.statSync(await dumpDatabase(targetDir)).size;

let uploadsFiles = 0;
const storageMode = ossConfigured() ? "oss" : "local";
if (storageMode === "local" && fs.existsSync(uploadsDir)) {
  fs.cpSync(uploadsDir, path.join(targetDir, "uploads"), { recursive: true });
  const count = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
      const full = path.join(dir, entry.name);
      return sum + (entry.isDirectory() ? count(full) : 1);
    }, 0);
  uploadsFiles = count(path.join(targetDir, "uploads"));
}

const manifest = {
  createdAt: new Date().toISOString(),
  database: "postgresql",
  databaseBytes,
  storage: storageMode,
  uploadsFiles,
  note:
    storageMode === "oss"
      ? "媒體存於 OSS，備份靠 bucket 版本/lifecycle；還原時無需處理 uploads。"
      : "還原時一併還原 uploads/ 到 data/uploads/。",
};
fs.writeFileSync(path.join(targetDir, "manifest.json"), JSON.stringify(manifest, null, 2));

const backups = fs
  .readdirSync(backupRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && entry.name.startsWith("backup-"))
  .map((entry) => entry.name)
  .sort()
  .reverse();
for (const stale of backups.slice(keep)) {
  fs.rmSync(path.join(backupRoot, stale), { recursive: true, force: true });
}

console.log(`backup ok: ${targetDir} (db ${databaseBytes} bytes, uploads ${uploadsFiles} files, storage ${storageMode}, keep ${keep})`);
