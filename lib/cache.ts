import { getRedis } from "./redis";

// Redis 快取 helper（仿 Hang-v）。fail-open：無 Redis 或任何錯誤 → 直接跑 fn。
// fn 拋出的錯誤不會被快取（caller 自行處理退避）。

export function serializeForCache(value: unknown): string {
  return JSON.stringify(value, (_key, item) => {
    if (item instanceof Date) return `__date:${item.toISOString()}`;
    return item;
  });
}

export function parseFromCache<T>(text: string): T {
  return JSON.parse(text, (_key, item) => {
    if (typeof item === "string" && item.startsWith("__date:")) return new Date(item.slice(7));
    return item;
  }) as T;
}

export async function cached<T>(key: string, ttlSeconds: number, fn: () => Promise<T>): Promise<T> {
  const redis = await getRedis();
  if (!redis) return fn();

  try {
    const hit = await redis.get(key);
    if (hit != null) return parseFromCache<T>(hit);
  } catch {
    /* 讀取失敗當 miss，但不會重跑 fn 兩次 */
  }

  const value = await fn();

  try {
    await redis.set(key, serializeForCache(value), "EX", ttlSeconds);
  } catch {
    /* 寫入失敗回傳結果即可 */
  }
  return value;
}
