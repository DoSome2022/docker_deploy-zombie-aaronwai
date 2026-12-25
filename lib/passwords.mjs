import crypto from "node:crypto";
import bcrypt from "bcryptjs";

// 密碼雜湊與驗證。支援三種格式：
// - scrypt$salt$hash：本專案原生格式（登入成功後 WP 匯入的舊 hash 會漸進升級成這個）
// - $wp$...：WordPress 6.8+（base64(hmac_sha384(password, "wp-sha384")) 後 bcrypt）
// - $P$...：phpass portable（WordPress 舊版）
// - 32 字元以下：legacy MD5
// - $2y$/$2a$/$2b$：純 bcrypt

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 32).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function needsRehash(stored) {
  return !String(stored || "").startsWith("scrypt$");
}

const ITOA64 = "./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function md5Raw(value) {
  return crypto.createHash("md5").update(value).digest();
}

function md5Hex(value) {
  return crypto.createHash("md5").update(value).digest("hex");
}

// phpass encode64：little-endian 6-bit 分組
function phpassEncode64(input) {
  let output = "";
  let i = 0;
  const count = 16;
  do {
    let value = input[i++];
    output += ITOA64[value & 0x3f];
    if (i < count) value |= input[i] << 8;
    output += ITOA64[(value >> 6) & 0x3f];
    if (i++ >= count) break;
    if (i < count) value |= input[i] << 16;
    output += ITOA64[(value >> 12) & 0x3f];
    if (i++ >= count) break;
    output += ITOA64[(value >> 18) & 0x3f];
  } while (i < count);
  return output;
}

function verifyPhpass(password, stored) {
  if (stored.length !== 34 || !stored.startsWith("$P$")) return false;
  const log2 = ITOA64.indexOf(stored[3]);
  if (log2 < 7 || log2 > 30) return false;
  const count = 1 << log2;
  const salt = stored.slice(4, 12);
  let hash = md5Raw(salt + password);
  // phpass 的 do-while 共執行 count 次（初始 1 次 + 迴圈 count 次）
  for (let i = 0; i < count; i++) hash = md5Raw(Buffer.concat([hash, Buffer.from(password, "utf8")]));
  const encoded = phpassEncode64(hash);
  const candidate = `$P$${stored[3]}${salt}${encoded}`;
  const a = Buffer.from(candidate);
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyWpBcrypt(password, stored) {
  // $wp$ 前綴 + bcrypt；WP 的 prehash 是 base64(hmac_sha384(password, "wp-sha384"))
  const target = stored.slice(3);
  const prehash = crypto.createHmac("sha384", "wp-sha384").update(password).digest("base64");
  try {
    return bcrypt.compareSync(prehash, target.replace(/^\$2y\$/, "$2b$"));
  } catch {
    return false;
  }
}

export function verifyPassword(password, stored) {
  if (typeof password !== "string" || !stored || password.length > 4096) return false;
  if (stored.startsWith("scrypt$")) {
    const [alg, salt, hash] = stored.split("$");
    if (alg !== "scrypt" || !salt || !hash) return false;
    const got = crypto.scryptSync(password, salt, 32);
    const exp = Buffer.from(hash, "hex");
    if (got.length !== exp.length) return false;
    return crypto.timingSafeEqual(got, exp);
  }
  if (stored.startsWith("$wp")) return verifyWpBcrypt(password, stored);
  if (stored.startsWith("$P$")) return verifyPhpass(password, stored);
  if (stored.length <= 32) {
    const a = Buffer.from(md5Hex(password));
    const b = Buffer.from(stored.toLowerCase());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (/^\$2[ayb]\$/.test(stored)) {
    try {
      return bcrypt.compareSync(password, stored.replace(/^\$2y\$/, "$2b$"));
    } catch {
      return false;
    }
  }
  return false;
}
