import { Pool } from "pg";

// 共享 PostgreSQL 連線池與查詢 helper。lazy singleton（globalThis.__awPgPool），
// 無 DATABASE_URL 時 throw 清楚錯誤（build 期不應觸發，pool 不會在 import 時建立）。

function getPool() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error("DATABASE_URL is required (set it in .env.local or the compose environment)");
  }
  const slot = globalThis;
  if (!slot.__awPgPool) {
    const pool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 15_000,
      query_timeout: 15_000,
      application_name: "aaronwai-web",
    });
    // 必須監聽：idle client 斷線時若無 listener 會 throw unhandled error 弄掛 process
    pool.on("error", (error) => {
      console.error("[pg] idle client error:", error.message);
    });
    slot.__awPgPool = pool;
  }
  return slot.__awPgPool;
}

export async function query(sql, params = []) {
  const result = await getPool().query(sql, params);
  return result.rows;
}

export async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] ?? null;
}

export async function execute(sql, params = []) {
  const result = await getPool().query(sql, params);
  return result.rowCount ?? 0;
}

export async function closePool() {
  const pool = globalThis.__awPgPool;
  if (pool) {
    globalThis.__awPgPool = undefined;
    await pool.end().catch(() => {});
  }
}

/**
 * 交易 helper。fn 收到綁定同一個 client 的 executor { query, one, execute }。
 * 交易內絕不可呼叫會再 checkout 連線的公開 DB 函數（會死鎖）— 一律用 *Tx 變體。
 * rollback: true 時必定 ROLLBACK 並回傳 fn 結果（供 selfCheck 的測試用）。
 */
export async function transaction(fn, { rollback = false } = {}) {
  const client = await getPool().connect();
  const tx = {
    query: (sql, params = []) => client.query(sql, params).then((result) => result.rows),
    one: (sql, params = []) => client.query(sql, params).then((result) => result.rows[0] ?? null),
    execute: (sql, params = []) => client.query(sql, params).then((result) => result.rowCount ?? 0),
    // multi-statement（schema.sql）：無參數走 simple query protocol 才支援
    exec: (sql) => client.query(sql),
  };
  try {
    await client.query("BEGIN");
    const result = await fn(tx);
    if (rollback) {
      await client.query("ROLLBACK");
    } else {
      await client.query("COMMIT");
    }
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* connection may already be broken */
    }
    throw error;
  } finally {
    client.release();
  }
}

/** 產生 "$1, $2, ..."（動態 IN 清單用；start 供長 SQL 中段使用）。 */
export function marks(count, start = 1) {
  return Array.from({ length: count }, (_, i) => `$${start + i}`).join(", ");
}

/** 分塊 multi-row INSERT（避免超過 65,535 參數上限）。rows 為參數陣列陣列。 */
export async function insertMany(executor, prefixSql, rows, suffixSql = "", chunkSize = 200) {
  const paramsPerRow = rows[0]?.length ?? 0;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const marksList = chunk.map((_, rowIndex) => `(${Array.from({ length: paramsPerRow }, (_, p) => `$${rowIndex * paramsPerRow + p + 1}`).join(", ")})`).join(", ");
    await executor.execute(`${prefixSql} ${marksList}${suffixSql ? ` ${suffixSql}` : ""}`, chunk.flat());
  }
}

export function isUniqueViolation(error) {
  return !!error && error.code === "23505";
}

export function isCheckViolation(error) {
  return !!error && error.code === "23514";
}
