import crypto from "node:crypto";
import Redis from "ioredis";

// Redis 整合（可選，仿 Hang-v）。REDIS_URL 未設定或連不上時全面 fail-open：
// getRedis() 回 null、fixedWindowLimit() 回 null，caller 降級到 SQLite 限流/記憶體快取。

type RedisState = {
  client: Redis;
  nextConnectAt: number;
};

type RedisGlobal = typeof globalThis & {
  __awRedis?: RedisState;
};

const CONNECT_COOLDOWN_MS = 5_000;

export function hashToken(value: string): string {
  return crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, 32);
}

export function getRedis(): Promise<Redis | null> {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return Promise.resolve(null);

  const slot = globalThis as RedisGlobal;
  if (!slot.__awRedis) {
    const client = new Redis(url, {
      lazyConnect: true,
      connectTimeout: 1000,
      commandTimeout: 1500,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      enableReadyCheck: true,
      connectionName: "aaronwai-web",
      retryStrategy: (times) => (times > 3 ? null : Math.min(200 * times, 1000)),
    });
    // 必須監聽：否則斷線會 throw unhandled error 弄掛 process
    client.on("error", () => {});
    slot.__awRedis = { client, nextConnectAt: 0 };
  }

  const state = slot.__awRedis;
  const now = Date.now();
  if (state.client.status === "ready") return Promise.resolve(state.client);
  if (now < state.nextConnectAt) return Promise.resolve(null);

  return state.client
    .connect()
    .then(() => {
      state.nextConnectAt = 0;
      return state.client;
    })
    .catch(() => {
      state.nextConnectAt = now + CONNECT_COOLDOWN_MS;
      return null;
    });
}

export async function closeRedis(): Promise<void> {
  const state = (globalThis as RedisGlobal).__awRedis;
  if (!state) return;
  try {
    await state.client.quit();
  } catch {
    state.client.disconnect();
  }
}

export async function deleteByPattern(pattern: string): Promise<void> {
  const redis = await getRedis();
  if (!redis) return;
  try {
    let cursor = "0";
    do {
      const [next, keys] = (await redis.scan(cursor, "MATCH", pattern, "COUNT", 200)) as [string, string[]];
      cursor = next;
      if (keys.length) await redis.del(...keys);
    } while (cursor !== "0");
  } catch {
    /* fail-open */
  }
}

// 固定窗口限流（原子 Lua：兩鍵首次 INCR 時設 EXPIRE）
export async function fixedWindowLimit(opts: {
  ipKey: string;
  globalKey: string;
  ipLimit: number;
  ipWindowSeconds: number;
  globalLimit: number;
  globalWindowSeconds: number;
}): Promise<{ allowed: boolean; retryAfter: number } | null> {
  const redis = await getRedis();
  if (!redis) return null;
  const script = `
    local ipCount = redis.call('INCR', KEYS[1])
    if ipCount == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
    local globalCount = redis.call('INCR', KEYS[2])
    if globalCount == 1 then redis.call('EXPIRE', KEYS[2], ARGV[2]) end
    local ipTtl = redis.call('TTL', KEYS[1])
    if ipTtl < 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]) ipTtl = ARGV[1] end
    local blocked = ipCount > tonumber(ARGV[3]) or globalCount > tonumber(ARGV[4])
    return { blocked and 1 or 0, ipTtl }
  `;
  try {
    const [blocked, ttl] = (await redis.eval(
      script,
      2,
      opts.ipKey,
      opts.globalKey,
      String(opts.ipWindowSeconds),
      String(opts.globalWindowSeconds),
      String(opts.ipLimit),
      String(opts.globalLimit),
    )) as [number, number];
    return { allowed: blocked === 0, retryAfter: Number(ttl) || opts.ipWindowSeconds };
  } catch {
    return null;
  }
}
