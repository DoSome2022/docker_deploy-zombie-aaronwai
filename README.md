  # Aaron 世界
  
  使用 **Next.js、React、TypeScript 及 PostgreSQL** 重建的繁體中文內容網站，將 WordPress 匯出資料轉為無狀態內容庫，並提供文章、媒體、留言及使用者管理後台。
  
  本專案展示 WordPress → Next.js 的內容遷移、舊 URL 相容，以及將前台與管理功能整合於同一個全端應用的做法。
  
  ## 功能
  
  ### 公開網站
  
  - 文章列表、特色文章輪播、搜尋、分類、標籤、作者及月份彙整。
  - 文章內文、相關文章、前後篇導覽及留言。
  - 會員限定內容及會員結帳流程。
  - 最新資訊：`/news/` 列表與文章頁（可選，Hang-v 資料庫驅動）。
  - SEO metadata、sitemaps、RSS 及 robots.txt。
  - 保留 `/wp-content/uploads/...` 媒體路徑，支援本地檔案及舊站媒體快取。
  
  ### 管理後台
  
  - 文章及頁面編輯器：視覺／HTML 模式、自動儲存、修訂及還原。
  - 分類、標籤、特色圖片、SEO 欄位、置頂及會員限定設定。
  - 媒體上傳、alt／caption 編輯及留言審批。
  - 使用者、角色、密碼、選單、側欄 widgets 及網站設定管理。
  - 遷移狀態、會員級別及 audit 紀錄。
  
  ### 可選整合
  
  - **Resend 或 SMTP**：寄送密碼重設及聯絡表單通知。
  - **Stripe Checkout**：會員方案付款與 webhook 狀態更新。
  - **最新資訊**：`/news/` 列表頁與 `/news/[slug]/` 文章頁 + navbar 下拉，內容來自 Hang-v 的 PostgreSQL `news` 表。
  - **Redis**：登入／留言／表單限流與「最新資訊」快取（可選，未設定自動降級）。
  - **本地備份**：`pg_dump` 資料庫 dump + uploads（local 模式）及備份 manifest。
  
  ## 技術架構
  
  | 部分 | 技術 |
  |---|---|
  | Frontend / Backend | Next.js 16 App Router、Server Actions、Route Handlers |
  | UI | React 19、TypeScript、CSS |
  | 資料庫 | PostgreSQL（`pg`，連線池 + 交易）；本機開發用 compose postgres |
  | 檔案儲存 | 阿里雲 OSS（可選；未設定時本地 `data/uploads/` 開發 fallback） |
  | HTML 清洗 | sanitize-html |
  | Email | Resend HTTP API 或 Nodemailer SMTP |
  | Payments | Stripe Checkout 及 webhook |
  
  確切依賴版本以 `package-lock.json` 為準。
  
  ## 本地啟動
  
  ### 環境需求
  
  - Node.js 22+（本專案驗證 22.20）。
  - npm。
  - 可寫入的本地檔案系統。
  
  ### 安裝與設定
  
  ```bash
  git clone https://github.com/OscarLoOscar/aaronwai.git
  cd aaronwai
  npm ci
  cp .env.example .env.local
  ```
  
  啟動前，編輯 `.env.local`：
  
  ```dotenv
  ADMIN_PASSWORD=replace-with-your-own-strong-password
  ADMIN_EMAIL=admin@example.com
  NEXT_PUBLIC_SITE_URL=http://localhost:3000
  ```
  
  ```bash
  npm run dev
  ```
  
  開啟 [http://localhost:3000](http://localhost:3000)。管理入口為 `/admin/`；登入頁為 `/login/?next=/admin/`。
  
  首次建立資料庫時（空 PostgreSQL），程式會從 `data/export/*.json` 匯入資料，並以 `ADMIN_PASSWORD` 設定本地 `admin` 帳戶。已有初始化紀錄（`seed_version`／`import_version`）的資料庫不會被匯出快照重新覆蓋；schema 套用以 advisory lock 保護，可多程序安全啟動。
  
  `ADMIN_PASSWORD` 只影響首次初始化。已有資料庫要改密碼，請使用後台使用者管理；單純更改環境變數不會重設現有帳戶。匯出快照不包含原 WordPress 使用者密碼；**從 MySQL 備份全量匯入的資料庫則保留原站密碼**（`$wp$`/phpass 格式，登入成功後自動升級為 scrypt），可直接用原站帳密登入。
  
  ## 常用指令
  
  | 指令 | 用途 |
  |---|---|
  | `npm run dev` | 啟動開發伺服器 |
  | `npm run build` | 建立 production build |
  | `npm start` | 啟動已建立的 production build |
  | `npm run check` | 執行資料庫自檢（seed 或匯入庫皆支援） |
  | `npm run backup` | 備份資料庫及 uploads |
  | `npm run import:wordpress` | 從 WordPress MySQL 備份全量匯入（見下節） |
  
  直接執行 Node.js 自檢／備份腳本時，如需載入 `.env.local`，可使用：
  
  ```bash
  node --env-file=.env.local lib/db.mjs
  node --env-file=.env.local scripts/backup.mjs
  ```
  
  `npm run check` 對「export JSON seed」資料庫執行固定斷言（120 篇文章、24 個頁面及特定排序）；對「MySQL 全量匯入」資料庫改驗通用不變量（FK 完整、路徑格式、會員方案與首頁存在等），另驗證 WordPress 密碼演算法 fixture（phpass / `$wp$` / MD5）。新增或修改內容後，seed 模式斷言可能失敗；它不是完整 Unit、Integration 或 E2E 測試套件。自檢亦可能在尚未初始化時建立本地資料庫。
  
  ## 環境變數
  
  完整清單見 [`.env.example`](.env.example)。所有值均應在本地或部署環境設定。
  
  | 變數 | 用途 |
  |---|---|
  | `ADMIN_PASSWORD` | 僅在「export JSON seed 建立全新資料庫」時讀取；已匯入 MySQL 備份的庫用原站密碼 |
  | `ADMIN_EMAIL` | 同上，seed 時的 admin Email |
  | `NEXT_PUBLIC_SITE_URL` | 公開網站 base URL，用於 metadata、sitemap 及通知連結等 |
  | `REDIS_URL` | 可選 Redis 連線（限流 + 快取）；未設定或連不上自動降級 |
  | `DATA_DIR` | 資料目錄覆寫（Docker 內為 `/app/data`；只影響 dev uploads fallback） |
  | `MYSQL_URL`、`WP_TABLE_PREFIX` | `npm run import:wordpress` 的來源 MySQL 與表前綴（預設 `wpyc_`） |
  | `DATABASE_URL` | 主資料庫 PostgreSQL 連線（compose 內自動指向 postgres 服務；生產指向阿里雲 RDS） |
  | `POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB` | compose postgres 服務的 dev 預設 |
  | `OSS_REGION`、`OSS_BUCKET`、`OSS_ACCESS_KEY_ID`、`OSS_ACCESS_KEY_SECRET`、`OSS_PUBLIC_URL` | 可選 OSS 媒體儲存；五個全設才算啟用 |
  | `OSS_KEY_PREFIX` | OSS object key 前綴，預設 `aaronwai/data/uploads`（bucket 內按專案分資料夾） |
  | `RESEND_API_KEY` | 啟用 Resend Email |
  | `SMTP_HOST`、`SMTP_PORT`、`SMTP_SECURE` | SMTP 連線設定 |
  | `SMTP_USER`、`SMTP_PASS` | SMTP 認證設定 |
  | `MAIL_FROM`、`CONTACT_EMAIL` | 寄件者及聯絡通知收件設定 |
  | `STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET` | Stripe Checkout 與 webhook 設定 |
  | `STRIPE_CURRENCY` | 付款幣別，預設 `hkd` |
| `HANGS_DATABASE_URL` | 「最新資訊」頁面與下拉的 PostgreSQL 連線字串（Hang-v 資料庫，僅讀取 `news` 表）；未設定即隱藏 | 
| `HANGS_NEWS_COUNT` | navbar 下拉顯示的新聞數量，預設 `6`，上限 `20` |
  | `PAYMENT_WEBHOOK_SECRET` | 手動付款 webhook 路徑的驗簽設定 |
  | `TRUSTED_PROXY_HOPS` | 可信 reverse proxy 層數，預設 `0` |
  | `BACKUP_KEEP` | 保留的本地備份數量，預設 `7` |
  | `BACKUP_DIR` | 備份目錄，預設 `backups/` |
  
  Email 及付款整合需要自行提供服務設定。未設定 Stripe 時，結帳只建立待處理的本地會員紀錄，不會完成真實扣款。現有 Stripe Checkout 使用單次付款模式，不應描述為已完成自動續訂系統。

### 最新資訊（可選）

`/news/` 列表頁、`/news/[slug]/` 文章頁與 navbar 下拉直接以 `pg` 連線 Hang-v 的 PostgreSQL `news` 表，只對 `status='published'` 發 SELECT，按 `published_at DESC NULLS LAST, created_at DESC` 排序。內容與 Hang-v 的「最新資訊」是同一份資料，但在本專案內顯示；文章內文為純文字、保留段落換行。列表每頁 24 篇分頁，並輸出 `news-sitemap.xml`。

- 未設定 `HANGS_DATABASE_URL`、連線失敗或沒有已發佈文章時，下拉與文章自動隱藏或回 404，不影響網站其他功能。
- 連線池每 process 最多 3 條連線，查詢 5 秒 timeout；結果快取 5 分鐘，失敗後 60 秒內不再重試。
- 建議為此用途建立唯讀資料庫角色，並以 RDS IP 白名單限制來源；本專案不會對該資料庫寫入。

### 從 WordPress 備份全量匯入（可選）

從原 cPanel WordPress 站的 **Duplicator 備份**（`installer.php` + `*_archive.zip`）全量匯入：文章（含草稿/private/future）、頁面、修訂、全部留言、使用者（**保留原站密碼 hash，可直接用原密碼登入**；登入成功後自動升級為 scrypt）、分類/tags、PMPro 會員級別與會籍、AIOSEO meta，以及全部媒體檔案。WP 內容中的 pmpro 會員保護會轉成 `members_only`（前台 server 端 gate，未登入不會進 HTML）；WPForms/SWPM/歷史訂單不在範圍，保留於原備份。

步驟（需要 Docker）：

```bash
# 1. 停止 app
# 2. 備份現況
npm run backup

# 3. 解出 SQL dump 與媒體（bsdtar 直接 strip wp-content/uploads/ 前綴）
Z=~/Downloads/<你的備份>.zip
mkdir -p data/import
unzip -p "$Z" 'dup-installer/dup-database__*.sql' > data/import/dup-database.sql
bsdtar -xf "$Z" -C data/uploads --strip-components 2 'wp-content/uploads/*'

# 4. 起一次性 MySQL 容器還原 dump（wpyc_ 前綴；init 需數分鐘）
docker compose --profile import up -d --wait mysql

# 5. 清空資料庫並匯入（腳本只在空庫執行；失敗會 rollback 可重跑）
#    首次匯入直接跑即可；重匯要先移除 pg_data volume 重開 postgres
docker compose up -d --wait postgres
npm run import:wordpress

# 6. 自檢 + 起 app
npm run check
npm run dev

# 7. 清理 MySQL 容器與 volume
docker compose --profile import rm -sf mysql
docker volume rm <project>_mysql_import
```

- 匯入以**單一交易**寫入 PostgreSQL（advisory lock 防並發）；來源資料與目標計數會在腳本內驗證並印出摘要。
- 匯入後 `settings.import_version` 標記使 export JSON seed 永不覆蓋；重匯需移除 `pg_data` volume 重開 postgres 再跑一次。
- 磁碟需求：zip 1.65GB + 解壓後 uploads 約 2.1GB（含兩個合共約 1.4GB 的 `.mov` 影片）。`BACKUP_KEEP=7` 的備份會重複計算 uploads，空間緊張時調低保留數。

### Redis（可選）

設定 `REDIS_URL` 後：

- **限流**：登入／重設／留言／聯絡表單改用 Redis 原子 Lua 固定窗口（IP + 全域雙鍵）；Redis 不可用時自動降級到 PostgreSQL `rate_limit_events`（bucket 級 advisory lock）。
- **快取**：「最新資訊」查詢（`aw:news:*`，TTL 5 分鐘；DB 錯誤不入快取）。
- **健康檢查**：`/api/health` 回 `{status, db, redis}` — DB down → 503；Redis down → 200 `degraded`（fail-open，非故障）；皆 up → 200 `ok`。

### 本地 Docker

```bash
NEXT_PUBLIC_SITE_URL=http://localhost:3001 docker compose up -d --build
# http://localhost:3001（app）+ 127.0.0.1:6390（redis）+ 127.0.0.1:5437（postgres）
```

- image 只含程式碼；只有 `./data/uploads` 以 bind mount 掛入 `/app/data/uploads`（未設定 OSS 時的開發 fallback），資料庫狀態全在 postgres 服務，app 容器本身無狀態。
- `NEXT_PUBLIC_SITE_URL` 是 build arg（內嵌於 build），改網域需重新 build；compose 預設 `http://localhost:3001`。
- healthcheck 用 `wget /api/health`；資料在 PostgreSQL，NPM 後方可水平擴展多個 app instance（schema 初始化有 advisory lock、session 在 DB、限流可用 Redis）。
- MySQL 服務只在 `--profile import` 時啟動，日常 `docker compose up -d` 不會帶起。

### OSS 媒體（可選，上線前執行一次）

```bash
# 1. 在 .env.local 填好 OSS_REGION / OSS_BUCKET / OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET / OSS_PUBLIC_URL
# 2. 預覽會上傳甚麼（不需 key）
npm run upload:media -- --dry-run
# 3. 上傳現有媒體（冪等，head 檢查已存在的會跳過，可中斷重跑）
npm run upload:media
```

- object key 佈局：`aaronwai/data/uploads/<rel>`（`OSS_KEY_PREFIX` 可改）；公開讀取靠 bucket policy / CDN。
- 上傳後前台 `/wp-content/uploads/*` 會 302 到 OSS；後台上傳的新媒體直接進 OSS；刪除媒體同步刪 OSS 物件。
- bucket 建議開版本控管或 lifecycle 作為媒體備份。

### 無狀態架構

- **app 容器零狀態**：所有內容、使用者、session、留言、會員、審計都在 PostgreSQL；Redis 只做快取與限流（可選）；媒體在 OSS（可選，未設定時用本地 uploads fallback）。
- 生產環境把 `DATABASE_URL` 指向阿里雲 RDS、設定五個 `OSS_*` 變數即可；同一 image 不需改動。
- SQLite（`data/site.sqlite`）已退役，驗證完成後可刪除舊檔。
  
  ## 目錄結構
  
  ```text
  app/
  ├── (public)/          # 公開頁面與 catch-all 路由
  ├── admin/             # 管理介面
  ├── api/               # 自動儲存及付款 webhook
  ├── wp-content/        # 舊媒體 URL 相容路由
  └── ...                # sitemaps、RSS、robots 等
  components/            # 共用 UI、編輯器、slider、圖片選擇器
  lib/                   # 資料庫、認證、Server Actions、Email、Stripe
  scripts/               # 備份工具
  data/
  ├── export/            # WordPress REST 匯出快照
  ├── site.sqlite        # 執行時建立的本地資料庫
  └── uploads/           # 上傳媒體及舊站媒體快取
  ```
  
  ## 部署與資料保存
  
  ```bash
  npm run build
  npm start
  ```
  
  應用程式本身無狀態：所有資料在 PostgreSQL（`DATABASE_URL`，生產指向阿里雲 RDS），媒體在 OSS（設定後）。`data/uploads/` 只是未設定 OSS 時的開發 fallback。NPM 反向代理後方可水平擴展多個 app instance；schema 初始化以 advisory lock 保護、session 存於資料庫、限流可用 Redis。
  
  正式環境需設定管理員密碼、正確公開 URL、HTTPS，以及符合實際 reverse proxy 的設定。使用 Email 或 Stripe 時，另設定寄件服務、公開 webhook URL及對應金鑰；付款 endpoint 為 `/api/webhooks/payment`。
  
  ### 舊站媒體依賴
  
  媒體路由先讀 `data/uploads/`（支援串流與 `Range`/206，可服務大影片）；找不到時直接 302 到 `https://aaronwai.com/wp-content/uploads/...`。全量匯入後 1438 個媒體檔已在本地；若未做匯入，本地資料庫獨立並不代表所有圖片已搬遷。
  
  切換原域名或關閉舊 WordPress 前，先補齊媒體並驗證引用。若新站本身部署在 `aaronwai.com`，現有 fallback 可能再次指向同一個 Next.js 路由；應先備齊檔案，或調整程式使用獨立的 legacy origin。
  
  ## 備份與還原
  
  ```bash
  npm run backup
  ```
  
  備份目錄包含：
  
  ```text
  backups/backup-<timestamp>/
  ├── site.sqlite
  ├── uploads/            # 原站有本地媒體時
  └── manifest.json
  ```
  
  程式使用 SQLite `VACUUM INTO` 建立資料庫副本，再複製 uploads；資料庫與檔案不是跨資源原子快照，如需嚴格一致備份，應在備份期間暫停寫入。超出 `BACKUP_KEEP` 的舊備份會自動移除，另安排異地保存。
  
  還原時停止應用程式，保留現況副本，再以備份資料庫及 uploads 還原。應同步處理舊 SQLite WAL／SHM 狀態，避免混用不同時間的檔案。`.env.local` 不包含在備份內，需另外安全保存。
  
  ## 驗證狀態
  
  Repository 提供資料庫自檢，但目前未配置 `test` script，亦未包含獨立 Unit／Integration／E2E 測試目錄或 GitHub Actions workflow。Build、自檢與完整功能驗收應分別記錄，不能以其中一項通過代表所有功能已驗證。
  
  ## 貢獻
  
  歡迎透過 [Issues](https://github.com/OscarLoOscar/aaronwai/issues) 回報問題，或提交聚焦單一改動的 Pull Request。
  
  回報時請提供重現步驟、預期／實際結果，以及 Node.js 版本。PR 請說明改動原因及實際執行的檢查；涉及資料或媒體時，補充相容性及遷移影響。
  
  請使用合成資料及 placeholder 分享重現案例，避免提交登入憑證、資料庫、備份或私人表單內容。
  
  ## 授權與內容來源
  
  本 repository 目前未附 `LICENSE`。程式碼、文章、品牌、圖片及其他第三方資產的使用權需分別確認；公開可見不代表已授予再利用授權。依賴套件按各自 license 使用。
