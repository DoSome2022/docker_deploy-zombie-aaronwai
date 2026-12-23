import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbPath = path.join(root, "data", "site.sqlite");
const uploadsDir = path.join(root, "data", "uploads");
const backupRoot = path.resolve(root, process.env.BACKUP_DIR || "backups");
const keep = Math.max(1, Number(process.env.BACKUP_KEEP || 7));

if (!fs.existsSync(dbPath)) {
  console.error("Database not found:", dbPath);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const targetDir = path.join(backupRoot, `backup-${stamp}`);
fs.mkdirSync(targetDir, { recursive: true });

const dbBackup = path.join(targetDir, "site.sqlite");
const db = new DatabaseSync(dbPath);
try {
  db.exec(`VACUUM INTO '${dbBackup.replace(/'/g, "''")}'`);
} finally {
  db.close();
}

let uploadsFiles = 0;
if (fs.existsSync(uploadsDir)) {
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
  databaseBytes: fs.statSync(dbBackup).size,
  uploadsFiles,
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

console.log(`backup ok: ${targetDir} (db ${manifest.databaseBytes} bytes, uploads ${uploadsFiles} files, keep ${keep})`);
