// 修復 WordPress 匯入管道產生嘅 mojibake（MySQL latin1/cp1252 雙重編碼）。
// 原理：dump 無 SET NAMES，MySQL entrypoint 以 latin1(cp1252) 連接收 UTF-8 字節 → 雙重編碼。
// 逆向：每個字元映射返原始字節（≤0xFF 直接映射 + cp1252 0x80-0x9F 特殊映射），再以 UTF-8 解碼。
// 安全守衛：只修「全字元可映射 + 解碼結果含 CJK」嘅值；真中文/emoji/Latin 文本一律不動。
// 用法：node --env-file-if-exists=.env.local scripts/fix-mojibake.mjs [--dry-run]
import pg from "pg";

const dryRun = process.argv.includes("--dry-run");

// MySQL latin1 對 0x80-0x9F 嘅 cp1252 特殊映射（其餘 0x81/0x8D/0x8F/0x90/0x9D 映射返 C1 控制字元）
const CP1252 = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84], [0x2026, 0x85],
  [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88], [0x2030, 0x89], [0x0160, 0x8a],
  [0x2039, 0x8b], [0x0152, 0x8c], [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92],
  [0x201c, 0x93], [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b], [0x0153, 0x9c],
  [0x017e, 0x9e], [0x0178, 0x9f],
]);

function repair(s) {
  if (typeof s !== "string" || s.length === 0) return null;
  const bytes = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c <= 0xff) bytes.push(c);
    else if (CP1252.has(c)) bytes.push(CP1252.get(c));
    else return null; // 含真 CJK/emoji 等 → 唔係純 mojibake
  }
  if (!bytes.some((b) => b >= 0x80)) return null; // 純 ASCII
  let fixed;
  try {
    fixed = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
  } catch {
    return null;
  }
  if (fixed === s) return null;
  if (!/[㐀-鿿]/.test(fixed)) return null; // 解碼結果冇 CJK → 唔郁（保護合法 Latin 文本）
  return fixed;
}

const TARGETS = [
  ["content", "id", ["title", "body_html", "excerpt", "meta_title", "meta_description", "image_url", "image_alt", "image_caption", "metadata"]],
  ["content_revisions", "id", ["title", "body_html", "excerpt", "meta_title", "meta_description", "image_url", "image_alt", "image_caption", "categories", "tags", "note"]],
  ["users", "id", ["display_name", "bio", "url"]],
  ["comments", "id", ["body", "author_snapshot"]],
  ["taxonomies", "id", ["name", "description"]],
  ["media", "id", ["original_path", "alt", "caption", "metadata"]],
  ["settings", "key", ["value"]],
  ["membership_plans", "id", ["name", "rules"]],
  ["roles", "id", ["name"]],
];

// DATABASE_URL（本地 compose 預設）優先；否則用 PG* 環境變數（配合外部 prompt 密碼，避免 URL 特殊字元問題）
const client = new pg.Client(
  process.env.DATABASE_URL
    ? { connectionString: process.env.DATABASE_URL }
    : {
        host: process.env.PGHOST || "127.0.0.1",
        port: Number(process.env.PGPORT || 5432),
        user: process.env.PGUSER || "postgres",
        password: process.env.PGPASSWORD || "",
        database: process.env.PGDATABASE || "aaronwai",
      }
);

await client.connect();
const report = [];
let totalFixed = 0;

try {
  await client.query("BEGIN");
  for (const [table, idCol, cols] of TARGETS) {
    const { rows } = await client.query(
      `SELECT "${idCol}" AS pk, ${cols.map((c) => `"${c}"`).join(", ")} FROM "${table}"`
    );
    for (const row of rows) {
      for (const col of cols) {
        const fixed = repair(row[col]);
        if (fixed === null) continue;
        totalFixed++;
        if (!dryRun) {
          await client.query(`UPDATE "${table}" SET "${col}" = $1 WHERE "${idCol}" = $2`, [fixed, row.pk]);
        }
        report.push(`${table}.${col} #${row.pk}: ${JSON.stringify(row[col]).slice(0, 60)} → ${JSON.stringify(fixed).slice(0, 60)}`);
      }
    }
  }
  if (dryRun) await client.query("ROLLBACK");
  else await client.query("COMMIT");
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  await client.end();
}

console.log(`\n${dryRun ? "[dry-run] " : ""}修復 ${totalFixed} 個欄位：`);
for (const line of report.slice(0, 40)) console.log("  " + line);
if (report.length > 40) console.log(`  ... 共 ${report.length} 行`);
