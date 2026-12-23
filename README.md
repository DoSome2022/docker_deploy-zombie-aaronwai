# Aaron 世界 — WordPress → Next.js

Next.js 15（App Router）重建版。首次啟動會由 `data/export/*.json`（WordPress REST 匯出快照）建立 `data/site.sqlite`；之後只會使用本機資料，不會再被匯出檔覆蓋。

## 開發

```bash
npm install
cp .env.example .env.local   # 設定自訂 ADMIN_PASSWORD / NEXT_PUBLIC_SITE_URL
npm run dev                  # http://localhost:3000
npm run check                # 資料庫自檢
npm run build && npm start   # 正式模式
```

## 管理員登入

- 後台入口：`/login/?next=/admin/`（或直接開 `/admin/` 會跳轉）
- 首次建立 DB 時，`admin` 帳號密碼取自 `ADMIN_PASSWORD`；開發模式如未設定，預設是 `dev-admin-change-me`。
- 登入後到 **用戶 → 編輯自己 → 新密碼** 設定自訂密碼（不用重開 DB）。亦可在該頁新增作者／管理員、改角色、停用帳號。
- 已有 DB 想改初始密碼：登入後在用戶管理改，或刪除 `data/site.sqlite*` 再以新 `ADMIN_PASSWORD` 重新 seed（會清除本機內容）。

## 後台功能（`/admin/`）

| 路徑 | 功能 |
| --- | --- |
| `/admin/` | 內容總覽、遷移狀態、會籍級別 |
| `/admin/edit/` | 新增／編輯文章或頁面：所見即所得編輯器（可切換 HTML 模式、粗體、標題、引用、清單、連結、圖片）、每 8 秒自動儲存、修訂記錄、標題、slug、路徑、狀態、時間、摘要、SEO、媒體庫圖片選擇器、alt、caption、分類、標籤（可即場新增）、留言開關、會員限定、置頂（sticky） |
| `/admin/revisions/?id=...` | 文章修訂記錄（包括自動儲存版本），可一鍵還原 |
| `/admin/taxonomies/` | 分類（名稱、slug、描述、顏色）與標籤管理 |
| `/admin/media/` | 上載圖片／PDF（上限 10MB）、修改 alt／caption、刪除 |
| `/admin/comments/` | 留言審批 |
| `/admin/users/` | 用戶管理、角色、密碼重設 |
| `/admin/widgets/` | 「熱門帖子」來源（置頂+最新／按 views／最新／手動路徑）、側欄與頁尾數量、標題、標籤雲標題 |
| `/admin/menus/` | 主選單（Header）與頁尾選單管理 |
| `/admin/settings/` | 網站標題、描述、首頁 SEO、電郵／Stripe 整合狀態 |

## 熱門帖子

- 預設模式 `sticky` 同 live WordPress 一致：先列置頂（sticky）文章，再用最新文章補足數量（側欄 6 篇、頁尾 5 篇）。在編輯器剔「置頂」即會排最前。
- `/admin/widgets/` 亦可切換：
  - `views`：按 `content.views` 由高至低（文章被瀏覽時會自動 +1）
  - `latest`：按發布時間最新
  - `manual`：按手動路徑次序
- 側欄與頁尾共用同一來源，數量分開設定。

## 單篇文章頁

- 同 live 一樣無側欄；依次顯示內文、留言、`You might also like`（同分類最新 3 篇）、`Other stories`（Next／Previous Story，按發布日期前後）。
- 留言標題為「發佈留言」並附「取消回覆」。
- 列表分頁為 `Page X of Y` + `Previous`／`Next`。
- views／read minutes 已按 live 120 篇文章更新（members-only 文章 live 唔顯示 views）。

## 電郵與付款（可選）

在 `.env.local` 設定：
- 電郵：`RESEND_API_KEY` 或 `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM`（可加 `CONTACT_EMAIL`）。設定後密碼重設同聯絡表單會真正寄出。
- 付款：`STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`（可加 `STRIPE_CURRENCY`，預設 `hkd`）。設定後會員結帳會建立 Stripe Checkout Session 並跳轉；`/api/webhooks/payment` 會驗證 Stripe 簽名並更新會籍狀態。未設定時沿用舊行為（只建待處理會籍）。

## WordPress 退役

- 所有 `/wp-content/uploads/...` 由 `app/wp-content/uploads/[...path]/route.ts` 提供：先讀本機 `data/uploads/`，沒有就由 `aaronwai.com` 抓一次並寫入 `data/uploads/`（之後唔再依賴 WP）。新上載媒體直接存 `data/uploads/`。
- 前台模板已改成相對路徑 `/wp-content/uploads/...`，文章內文及 srcset 亦會自動改寫。
- 直接喺後台寫新文章、上載圖片、指定作者；資料只存本機 SQLite，唔會同步 WP。

## Security

- Security headers（`proxy.ts`）：CSP、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy`、`Permissions-Policy`、COOP；HTTPS 請求（`x-forwarded-proto: https` 或直接 HTTPS）會加 HSTS。
- HTML 內文同留言用 `sanitize-html` 清洗（iframe 只准 Google Maps／YouTube／Vimeo）；JSON-LD 會 escape `<`、`>`、`&`。
- Rate limit 存 SQLite（重啟唔會清零）。預設唔信 `X-Forwarded-For`；放喺 reverse proxy 後面時設定 `TRUSTED_PROXY_HOPS`（例如 nginx 一層就 `TRUSTED_PROXY_HOPS=1`）。
- 失敗登入、rate limit 會寫入 `audit`；15 分鐘內 5 次失敗登入或 3 次 rate limit 會經已設定嘅電郵服務發 alert 去 `CONTACT_EMAIL`／`MAIL_FROM`。後台 `/admin/audit/` 可睇最近 300 筆記錄。
- 正式環境（`NODE_ENV=production`）如果 admin 仲用緊預設密碼 `dev-admin-change-me`，登入後會被強制帶去 `/change-password/` 改密碼，改完會 revoke 舊 session 並要求重新登入。
- 上載檔案會檢查 magic bytes（JPG/PNG/GIF/WebP/AVIF/PDF），唔符會拒絕；PDF 用 `Content-Disposition: attachment` 下載。

## Backup

```bash
npm run backup        # 建立 backups/backup-<timestamp>/：site.sqlite (VACUUM INTO) + uploads + manifest.json
BACKUP_KEEP=14 npm run backup
```

建議每日 cron（例如 `0 3 * * * cd /path/to/aaronwai && npm run backup`），再將 `backups/` 同步去另一個位置（rsync／S3）。還原：停 app → 用 backup 入面嘅 `site.sqlite` 覆蓋 `data/site.sqlite`，`uploads/` 覆蓋 `data/uploads/` → 重開 app。`.env.local` 唔會入 backup，請另外安全保存。`backups/` 已 gitignore。
