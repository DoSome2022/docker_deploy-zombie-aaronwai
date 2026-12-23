  # Aaron 世界
  
  使用 **Next.js、React、TypeScript 及 SQLite** 重建的繁體中文內容網站，將 WordPress 匯出資料轉為本地內容庫，並提供文章、媒體、留言及使用者管理後台。
  
  本專案展示 WordPress → Next.js 的內容遷移、舊 URL 相容，以及將前台與管理功能整合於同一個全端應用的做法。
  
  ## 功能
  
  ### 公開網站
  
  - 文章列表、特色文章輪播、搜尋、分類、標籤、作者及月份彙整。
  - 文章內文、相關文章、前後篇導覽及留言。
  - 會員限定內容及會員結帳流程。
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
  - **本地備份**：SQLite、uploads 及備份 manifest。
  
  ## 技術架構
  
  | 部分 | 技術 |
  |---|---|
  | Frontend / Backend | Next.js 16 App Router、Server Actions、Route Handlers |
  | UI | React 19、TypeScript、CSS |
  | 資料庫 | SQLite，使用 Node.js `node:sqlite` |
  | 檔案儲存 | 本地 `data/uploads/` |
  | HTML 清洗 | sanitize-html |
  | Email | Resend HTTP API 或 Nodemailer SMTP |
  | Payments | Stripe Checkout 及 webhook |
  
  確切依賴版本以 `package-lock.json` 為準。
  
  ## 本地啟動
  
  ### 環境需求
  
  - Node.js 24，或經本專案驗證且支援 `node:sqlite` 的相容版本。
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
  
  首次建立資料庫時，程式會從 `data/export/*.json` 匯入資料至 `data/site.sqlite`，並以 `ADMIN_PASSWORD` 設定本地 `admin` 帳戶。已有初始化紀錄的資料庫不會被匯出快照重新覆蓋。
  
  `ADMIN_PASSWORD` 只影響首次初始化。已有資料庫要改密碼，請使用後台使用者管理；單純更改環境變數不會重設現有帳戶。匯出快照不包含原 WordPress 使用者密碼，因此不能假設原站帳密可直接登入。
  
  ## 常用指令
  
  | 指令 | 用途 |
  |---|---|
  | `npm run dev` | 啟動開發伺服器 |
  | `npm run build` | 建立 production build |
  | `npm start` | 啟動已建立的 production build |
  | `npm run check` | 執行資料庫及 seed 基準自檢 |
  | `npm run backup` | 備份資料庫及 uploads |
  
  直接執行 Node.js 自檢／備份腳本時，如需載入 `.env.local`，可使用：
  
  ```bash
  node --env-file=.env.local lib/db.mjs
  node --env-file=.env.local scripts/backup.mjs
  ```
  
  `npm run check` 包含對匯出快照的固定斷言，例如 120 篇文章、24 個頁面及特定排序。新增或修改內容後，這類斷言可能失敗；它不是完整 Unit、Integration 或 E2E 測試套件。自檢亦可能在尚未初始化時建立本地資料庫。
  
  ## 環境變數
  
  完整清單見 [`.env.example`](.env.example)。所有值均應在本地或部署環境設定。
  
  | 變數 | 用途 |
  |---|---|
  | `ADMIN_PASSWORD` | 首次初始化本地管理員密碼 |
  | `ADMIN_EMAIL` | 首次初始化本地管理員 Email |
  | `NEXT_PUBLIC_SITE_URL` | 公開網站 base URL，用於 metadata、sitemap 及通知連結等 |
  | `RESEND_API_KEY` | 啟用 Resend Email |
  | `SMTP_HOST`、`SMTP_PORT`、`SMTP_SECURE` | SMTP 連線設定 |
  | `SMTP_USER`、`SMTP_PASS` | SMTP 認證設定 |
  | `MAIL_FROM`、`CONTACT_EMAIL` | 寄件者及聯絡通知收件設定 |
  | `STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET` | Stripe Checkout 與 webhook 設定 |
  | `STRIPE_CURRENCY` | 付款幣別，預設 `hkd` |
  | `PAYMENT_WEBHOOK_SECRET` | 手動付款 webhook 路徑的驗簽設定 |
  | `TRUSTED_PROXY_HOPS` | 可信 reverse proxy 層數，預設 `0` |
  | `BACKUP_KEEP` | 保留的本地備份數量，預設 `7` |
  | `BACKUP_DIR` | 備份目錄，預設 `backups/` |
  
  Email 及付款整合需要自行提供服務設定。未設定 Stripe 時，結帳只建立待處理的本地會員紀錄，不會完成真實扣款。現有 Stripe Checkout 使用單次付款模式，不應描述為已完成自動續訂系統。
  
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
  
  使用支援 Node.js、持久本地磁碟及 SQLite 的部署環境。`data/site.sqlite`、其 WAL 相關檔案及 `data/uploads/` 必須保留，不能在 redeploy 時被清除。現有本地儲存架構不適合直接部署到無持久磁碟的執行環境；多 instance 部署亦需另行設計資料庫及媒體共享策略。
  
  正式環境需設定管理員密碼、正確公開 URL、HTTPS，以及符合實際 reverse proxy 的設定。使用 Email 或 Stripe 時，另設定寄件服務、公開 webhook URL及對應金鑰；付款 endpoint 為 `/api/webhooks/payment`。
  
  ### 舊站媒體依賴
  
  媒體路由先讀 `data/uploads/`；找不到時，會向 `https://aaronwai.com/wp-content/uploads/...` 抓取並嘗試快取。因此，本地資料庫已獨立並不代表所有圖片已完成搬遷。
  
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
