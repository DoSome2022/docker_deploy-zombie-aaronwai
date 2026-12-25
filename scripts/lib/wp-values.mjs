// WordPress 值轉換純函數（無 DB 存取，供 import-wordpress.mjs 使用）

const ZERO_DATE = /^0000-00-00/;

/** WP datetime "YYYY-MM-DD HH:MM:SS" → ISO；zero date 或空 → null。offsetHours 為 WP gmt_offset（本地 → UTC）。 */
export function wpToIso(value, offsetHours = 0) {
  if (!value) return null;
  const text = String(value).trim();
  if (ZERO_DATE.test(text)) return null;
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])));
  if (Number.isNaN(date.getTime())) return null;
  const shifted = new Date(date.getTime() - (Number(offsetHours) || 0) * 3600_000);
  return shifted.toISOString();
}

/** WP 本地時間（不入時區轉換，直接正規化字串），zero → fallback。 */
export function wpLocal(value, fallback = "") {
  if (!value) return fallback;
  const text = String(value).trim();
  if (ZERO_DATE.test(text)) return fallback;
  const m = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  return m ? `${m[1]} ${m[2]}` : fallback;
}

/** WP slug 是 UTF-8 percent-encoded；解碼並處理過長/空。 */
export function decodeWpSlug(slug) {
  try {
    return decodeURIComponent(String(slug || ""));
  } catch {
    return String(slug || "");
  }
}

/** PHP serialize 解析（子集：array/string/int/bool/null，不含物件）。 */
export function parsePhpSerialized(text) {
  const s = String(text || "").trim();
  if (!s) return null;
  let pos = 0;
  function fail() {
    throw new Error(`serialize parse fail at ${pos}: ${s.slice(pos, pos + 30)}`);
  }
  function readValue() {
    const ch = s[pos];
    if (ch === "N") {
      if (s[pos + 1] !== ";") fail();
      pos += 2;
      return null;
    }
    if (ch === "b") {
      if (s[pos + 1] !== ":") fail();
      const end = s.indexOf(";", pos);
      if (end < 0) fail();
      const v = s.slice(pos + 2, end) === "1";
      pos = end + 1;
      return v;
    }
    if (ch === "i" || ch === "d") {
      const end = s.indexOf(";", pos);
      if (end < 0) fail();
      const raw = s.slice(pos + 2, end);
      pos = end + 1;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    }
    if (ch === "s") {
      const colon = s.indexOf(":", pos + 2);
      if (colon < 0) fail();
      const len = Number(s.slice(pos + 2, colon));
      if (!Number.isInteger(len) || len < 0) fail();
      pos = colon + 1;
      if (s[pos] !== '"') fail();
      const raw = s.slice(pos + 1, pos + 1 + len);
      if (s[pos + 1 + len] !== '"') fail();
      pos = pos + 2 + len;
      if (s[pos] !== ";") fail();
      pos += 1;
      return raw;
    }
    if (ch === "a") {
      const colon = s.indexOf(":", pos + 2);
      if (colon < 0) fail();
      const count = Number(s.slice(pos + 2, colon));
      if (!Number.isInteger(count) || count < 0 || count > 10000) fail();
      pos = colon + 1;
      if (s[pos] !== "{") fail();
      pos += 1;
      const entries = [];
      for (let i = 0; i < count; i++) {
        const key = readValue();
        entries.push([key, readValue()]);
      }
      if (s[pos] !== "}") fail();
      pos += 1;
      // 字串 key → object（PHP associative）；全數字 key → array（PHP 列表）
      if (entries.every(([key]) => key === null || /^\d+$/.test(String(key)))) {
        return entries.map(([, value]) => value);
      }
      const out = {};
      for (const [key, value] of entries) out[String(key)] = value;
      return out;
    }
    fail();
  }
  const value = readValue();
  return value;
}

/** wpyc_capabilities / wp_capabilities → 角色名（優先序）。 */
export function parseWpCapabilities(serialized) {
  try {
    const caps = parsePhpSerialized(serialized);
    if (!caps || typeof caps !== "object") return null;
    for (const role of ["administrator", "editor", "author", "contributor", "subscriber"]) {
      if (caps[role] === true || caps[role] === 1 || caps[role] === "1") return role;
    }
    return null;
  } catch {
    return null;
  }
}

/** sticky_posts option（a:2:{i:0;i:123;...}）→ 數字陣列。 */
export function parseStickyPostIds(serialized) {
  try {
    const values = parsePhpSerialized(serialized);
    if (!Array.isArray(values)) return [];
    return values.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  } catch {
    return [];
  }
}

/** _wp_attachment_metadata → {width, height, file, sizes}。 */
export function parseAttachmentMeta(serialized) {
  try {
    const meta = parsePhpSerialized(serialized);
    if (!meta || typeof meta !== "object") return {};
    const width = Number(meta.width) || null;
    const height = Number(meta.height) || null;
    const sizes = meta.sizes && typeof meta.sizes === "object" ? Object.entries(meta.sizes).map(([name, s]) => ({
      name,
      file: typeof s === "object" && s ? s.file : undefined,
      width: typeof s === "object" && s ? Number(s.width) || undefined : undefined,
      height: typeof s === "object" && s ? Number(s.height) || undefined : undefined,
    })) : [];
    return { width, height, file: meta.file || undefined, sizes };
  } catch {
    return {};
  }
}

/** permalink_structure + post → public path；失敗回 null（caller 用 guid fallback）。 */
export function postPathFromStructure(post, structure) {
  const s = String(structure || "");
  if (!s.includes("%postname%") && !s.includes("%post_id%")) return null;
  const date = String(post.post_date || "").slice(0, 10);
  const [y, m, d] = date.split("-");
  const slug = decodeWpSlug(post.post_name || "") || `draft-${post.ID}`;
  const segments = s
    .split("/")
    .filter(Boolean)
    .map((seg) => {
      switch (seg) {
        case "%year%":
          return y || "0000";
        case "%monthnum%":
          return m || "00";
        case "%day%":
          return d || "00";
        case "%postname%":
          return slug;
        case "%post_id%":
          return String(post.ID);
        default:
          return decodeURIComponentSafe(seg);
      }
    });
  return `/${segments.join("/")}/`;
}

function decodeURIComponentSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** 頁面階層路徑：由 parent 鏈組成。collisions: Map<path, count>。 */
export function buildPagePath(page, parentChain, collisions) {
  const parts = [];
  let current = page;
  const seen = new Set();
  while (current && !seen.has(current.ID)) {
    seen.add(current.ID);
    parts.unshift(decodeWpSlug(current.post_name || "") || `page-${current.ID}`);
    current = parentChain.get(current.post_parent) || null;
  }
  let path = `/${parts.join("/")}/`;
  const clash = collisions.get(path);
  if (clash) {
    path = `/${parts.join("/")}-${page.ID}/`;
  }
  collisions.set(path, page.ID);
  return path;
}
