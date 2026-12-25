import path from "node:path";
import { fileURLToPath } from "node:url";

// DB-free 路徑模組（db.mjs、uploads route、importer、backup 共用）
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(root, "data");
export const exportDir = path.join(dataDir, "export");
export const uploadsDir = path.join(dataDir, "uploads");
export { root };
