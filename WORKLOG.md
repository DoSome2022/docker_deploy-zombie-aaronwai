# 工作記錄 (Work Log)

本記錄涵蓋 aaronwai 專案從「了解現況」到「無狀態化 + OSS + GitHub 發佈 + RDS 上雲」的全部工作。
時間以香港時間 (HKT, UTC+8) 為準。每條記錄說明**做了甚麼**與**為甚麼這樣做**。

---

## 2026-12-23（第一天：認識專案）

### 項目探索與運行
- **做**:閱讀 README 與程式碼結構,確認專案是「Aaron 世界」—— WordPress → Next.js 16 重建的內容網站(SQLite + `data/export` JSON 匯出快照)。
- **為甚麼**:任何改動前先建立全貌,避免在不了解資料流的情況下動工。

### 確認 security headers
- **做**:確認 `proxy.ts` 已設定 CSP / nosniff / X-Frame-Options DENY / HSTS 等。
- **為甚麼**:用戶問「有沒有加 header」,直接對照程式碼回答(有,在 proxy 層)。

### 首次運行 dev server
- **做**:用 nvm Node **22.20.0** 啟動(專案要求 Node 24,但 22.13+ 已支援 `node:sqlite`),建立 `.env.local`,port 3002(3000 被佔)。
- **為甚麼**:用戶要求「運行這項目」;選 Node 22 是因為本機沒有 Node 24,22 經實測可用。首次啟動自動從 export JSON seed 出 144 篇內容(120 文章 + 24 頁面)。

### navbar「最新資訊」需求(第一版:外連 Hang-v)
- **做**:探索 `/Users/user/Desktop/Hang-v`(實瀚科技專案)與其阿里雲 RDS PostgreSQL,確認 `news` 表有 4017 篇 published 文章;在 navbar 加「最新資訊」下拉,外連 Hang-v 文章頁。
- **為甚麼**:用戶想把 Hang-v 的「最新資訊」資料放上 navbar。第一版做成外連,是因為當時理解為「跳去 Hang-v 站」。

## 2026-12-24（第二天:需求修正 + 全量匯入 + Redis + Docker + 無狀態化）

### 修正:「最新資訊」改為本專案內顯示
- **做**:用戶澄清不應外連 — 改為 aaronwai 自建 `/news/` 列表頁 + `/news/[slug]/` 文章頁(仿 Hang-v 框架),navbar 內連,新增 `news-sitemap.xml`。
- **為甚麼**:資料同一來源(雲 DB),但內容要在本專案內瀏覽。列表 24 篇/頁分頁(共 168 頁);修正了 bulk 匯入文章 timestamp 相同造成的排序不確定(id DESC tiebreaker)。

### 重設本地 admin 密碼
- **做**:把 admin 帳戶密碼重設為用戶指定的值(存成 scrypt)。
- **為甚麼**:用戶要求,方便本地登入後台。

### 認識 cPanel 備份與資料流
- **做**:解釋本專案資料流(SQLite + export JSON 一次性 seed + uploads fallback 舊站),並檢視用戶下載的 **Duplicator 備份**(installer.php + 1.65GB archive,內含 MySQL dump 80 張 `wpyc_` 表 + 1542 個媒體檔含 2 個 ~1.4GB .mov)。
- **為甚麼**:用戶想用備份做數據來源,先讓用戶理解現有資料從哪來、備份與現有資料的差異,再決定怎麼用。

### Phase 1 規劃(用戶拍板 4 個決策)
- **做**:確認策略 — (1) **漸進式**:先匯入備份、保留 SQLite,PG 重寫放第二階段;(2) 本地 Docker Desktop 先跑通;(3) Redis **快取 + 限流都做**;(4) **全量遷移**(含原站密碼 hash、pmpro 會員、全部媒體)。
- **為甚麼**:這些決策決定工程範圍,先問清楚避免做錯方向。

### 全量匯入(SQLite 目標)
- **做**:解壓備份 → 把 dump 的 80 張 MyISAM 表全轉 InnoDB(修 MySQL 8.0 索引 1000 bytes 上限錯誤)→ 起一次性 MySQL 容器還原 → 寫 `scripts/import-wordpress.mjs` 全量匯入:121 文章(含 draft)、25 頁面、223 修訂、46 留言、5 使用者、128 附件、3 PMPro 級別、11 會籍。
- **為甚麼**:MyISAM 在 MySQL 8.0 + utf8mb4 下索引超限無法還原,InnoDB 語法相容且無 FULLTEXT 依賴。匯入過程修了三個 bug:bigint 字串 ID 正規化、revision parent 前綴、content_media 的 FK 插入順序。

### WP 密碼演算法支援
- **做**:新建 `lib/passwords.mjs`,支援 scrypt(本專案)+ `$wp$`(WP 6.8+ HMAC-SHA384+bcrypt)+ phpass `$P$` + legacy MD5;**用 PHP 容器產生外部測試向量**驗證(抓到 phpass off-by-one);登入成功自動升級為 scrypt。
- **為甚麼**:備份保留原站密碼 hash,必須讓原站帳號可以直接登入;自測向量保證演算法不是自圓其說。

### 會員內容 server 端 gate
- **做**:`members_only` 文章在 route 邊界擋下(未登入/無會籍 → 只顯示 gate,內文與留言表單完全不進 HTML/RSC payload)。
- **為甚麼**:全量匯入後會員文章有真實內文,原 seed 只有佔位;不擋等於付費內容外洩。

### uploads 路由串流 + Range
- **做**:改為 `createReadStream` 串流,支援 Range/206/416,補 `mov` MIME;缺檔改 302 舊站(不再整檔 fetch 入記憶體)。
- **為甚麼**:匯入含 528MB/844MB 的 .mov,原本 readFile 全檔入記憶體會 OOM 且影片無法 seek。

### Redis 整合(仿 Hang-v)
- **做**:`lib/redis.ts`(ioredis fail-open + 原子 Lua 固定窗口限流)+ `lib/cache.ts`;login/reset/comment/contact 限流改 Redis 優先、SQLite fallback;**修掉 login 限流缺 await 的 bug**(原本完全沒生效);news 查詢包 Redis 快取;新增 `/api/health`。
- **為甚麼**:用戶要「緩衝 + 限流」;fail-open 設計保證 Redis 掛掉不影響網站。

### Docker 化
- **做**:`Dockerfile`(node:22-alpine standalone)、`docker-compose.yml`(app 3001 + redis)、`.dockerignore`;修 build 期 seed 碰 DB 的問題(`NEXT_PHASE` 守衛 + posts.json 存在檢查);redis 埠 6380 被佔改 6390。
- **為甚麼**:用戶要 Docker 部署;build 不能依賴資料庫/環境檔。

## 2026-12-24（晚上:Phase 2 無狀態化）

### 「轉無狀態」規劃(用戶拍板)
- **做**:確認 — PG 用 **compose 開發 + 阿里雲 RDS 生產**;媒體用 **OSS**;範圍**先改造、本地驗證**(不上雲)。
- **為甚麼**:無狀態是為了 server 層面(NPM 反代、未來多實例)能順利部署;先本地驗證降低風險。

### 資料層重寫 SQLite → async PostgreSQL(最大工程)
- **做**:新建 `lib/pg.mjs`(pool/transaction/marks/insertMany)、`lib/schema.sql`(21 表 DDL)、`lib/paths.mjs`、`lib/oss.mjs`、`lib/storage.mjs`;**`lib/db.mjs` 全改寫(~1900 行)**:82 個函數同名同形狀全變 async,advisory lock 保護 bootstrap/seed,全部 mutation 包交易(`*Tx` 紀律防死鎖),SQL 全翻譯(`?`→`$n`、`ON CONFLICT`、`NULLS LAST`、`::int`),`siteSettings()` 加 build 期守衛。**24 個 caller 檔案**全部 await 化(tsc 全清)。
- **為甚麼**:SQLite 是單機同步的,無法多實例/無狀態;這是計劃中 Phase 2 的核心。用 raw `pg` 而非 ORM,是為了最小化改寫成本(手寫 SQL 逐句翻譯)。

### 匯入/備份腳本改 PG
- **做**:`import-wordpress.mjs` 改寫入 PG(同一交易 + advisory lock + OSS 前置上傳);`backup.mjs` 改 `pg_dump --format=custom`(本機無 pg_dump 時用 compose exec fallback)。
- **為甚麼**:資料庫換了,配套工具必須跟上;PG 沒有 `VACUUM INTO`。

### PG 匯入 + 驗證
- **做**:重置 pg_data → 重跑匯入 → 計數與 SQLite 基準**完全一致**(5/121/25/46/128/223/3/11)→ `npm run check` 過 → compose 三容器 healthy → 停 postgres 驗證 503 與自動恢復 → sitemaps/feed/Range 全過 → 殘留掃描零命中。
- **為甚麼**:換資料庫後必須證明行為等價;fail-open 測試證明單點故障不拖垮網站。

## 2026-12-25（第三天:OSS + 發佈）

### OSS key 佈局
- **做**:object key 前綴改為 **`aaronwai/data/uploads`**(`OSS_KEY_PREFIX` 可覆寫),讓 bucket 內一眼看出哪些檔案屬於 aaronwai。
- **為甚麼**:用戶要求;未來同一 bucket 放多專案時各用各的資料夾。

### OSS 整合補齊 + 連線測試
- **做**:新增 `scripts/upload-media.mjs`(把現有 1.55GB 媒體上傳 OSS,冪等/可續傳/--dry-run);`.env.local` 放 OSS 佔位;用戶填 key 後實測:**上傳 → 公開讀取 200 → 刪除 → 404** 全過(bucket: ite-teacher-fold.oss-cn-hongkong)。
- **為甚麼**:匯入時 OSS 未設定,現有媒體都在本地,需要事後上傳通道;實測證明 bucket 公開讀與權限正確。

### GitHub 發佈
- **做**:一個 commit(56 檔,+5578/−1783)推送到 `github.com:DoSome2022/docker_deploy-zombie-aaronwai`(origin 從 OscarLoOscar/aaronwai 改指);HTTPS 推送失敗後改走用戶已設定好的 SSH key。
- **為甚麼**:用戶要求把專案放上 GitHub;推送前確認 `.env.local`/DB/uploads/備份全部被 gitignore,密鑰掃描零命中。

## 2026-12-26(第四天:RDS 選型與方向確認)

### 檢視 cPanel 備份
- **做**:檢視用戶下載嘅 Duplicator 備份(`installer.php` + 1.65GB archive),確認內含 80 張 `wpyc_` 表嘅 MySQL dump(9.6MB、utf8mb4、MyISAM),抽出嚟驗證過無 `CREATE DATABASE`/`USE` 語句。
- **為甚麼**:用戶想把舊站數據搬去阿里雲,先確認手上備份嘅性質,先決定搬法。

### RDS 選型確認
- **做**:用戶建立咗 RDS **PostgreSQL** 實例(香港,`pgm-3ns197emu97m4y1ieo`,庫 aaronwai、帳號 ite_admin);一度以為 WordPress 需要 MySQL 而建議轉買,確認專案已係 **Next.js + PostgreSQL** 架構(Phase 2,見 12-24 記錄)後,保留 PG 實例重用,並確認用戶只想「先數據入 RDS、部署遲啲」。
- **為甚麼**:本專案資料層已係 PG,RDS PG 先係正確選擇;避免用戶錯買 MySQL 實例浪費錢。

## 2026-12-27(第五天:數據上雲 + mojibake 修復 + news bug)

### 數據入 RDS(PG16)
- **做**:確認本地 compose PG 數據完好(計數 5/121/25/46/128/223/3/11)→ `pg_dump --format=custom --no-owner`(412K)→ 經 postgres:16 容器 `pg_restore --clean --if-exists --no-owner` 還原去 RDS;白名單/外網連通性先測通,再還原 + 驗證計數一致。
- **為甚麼**:RDS 版本同本地一致(PG16),dump/restore 最穩陣;restore 經同版本容器執行,避開本機冇 pg_dump/pg_restore 嘅版本問題。

### 發現全庫中文 mojibake
- **做**:RDS 驗證時發現中文標題全係「å¹¾å...」式亂碼;字節分析確認係 UTF-8 被當 Latin-1 再編碼嘅**雙重編碼**;逐層排查(dump 字節乾淨 e5b9be... → MySQL 容器已係 mojibake c3a5c2b9...)鎖定根因。
- **為甚麼**:Duplicator dump **無 `SET NAMES`** 語句,MySQL 容器 entrypoint 以 latin1(即 MySQL 版 cp1252)連接收 UTF-8 字節 → 落庫時雙重編碼;匯入腳本照單全收。之前只驗證咗計數、冇抽查中文,所以一路冇發現。

### mojibake 修復(336 欄位)
- **做**:新增 `scripts/fix-mojibake.mjs` —— 逐字元逆向映射(≤0xFF 直接映射 + cp1252 0x80-0x9F 特殊映射表),安全守衛:只修「全字元可映射 + 解碼結果含 CJK」嘅值,真中文/emoji/Latin 文本一律不動;`--dry-run` 確認後正式修復 **336 個欄位**,計數不變、重掃零殘留。另喺 `data/import/dup-database.sql` 開頭加 `SET NAMES utf8mb4` 根治將來嘅重匯入。修復後重新 dump → 重新還原 RDS,中文全部正常(「幾十年黎,有咩淘汰極都仲有?」)。
- **為甚麼**:SQL 層 `convert_to(WIN1252)` 會因 cp1252 未定義字節(0x81/0x8D/0x8F/0x90/0x9D)報錯,必須 Node 字節級逆向;守衛確保唔會誤傷合法 Latin 文本(如 Café)。

### 修復 news 詳情頁 bug(生產 log 發現)
- **做**:用戶生產 log(寶塔 Docker)見 `[news] detail query failed: d is not a function`;定位到 `lib/news.ts` `getNewsBySlug` 內 `const cached = slugCache.get(slug)` **遮蔽**咗頂部匯入嘅 `cached()` 函數,第 176 行 call 咗個 Map 值;改名 `slugHit`,tsc 通過,本地實測 `/news/news-2393/` HTTP 200 + 內容正常、錯誤消失。
- **為甚麼**:變數遮蔽令每次開新聞詳情頁都 throw,靠 catch 兜住所以網站冇死、只係新聞詳情一直攞唔到內容;minify 後變數名變 `d` 令訊息難以直接辨認。另 log 嘅 `Server Reference ID ... Received "x"` 判斷為外部掃描器探測噪音(真正 action ID 係長 hash),待用戶確認實際撳掣有冇受影響。

## 2026-12-27(晚上:生產上線調試 + 死圖修復)

### compose DATABASE_URL 改由 .env 提供
- **做**:`docker-compose.yml` app 原本硬編碼 DATABASE_URL 指去本機 postgres;改為 `${DATABASE_URL:-dev 預設}`(commit 0770d52),伺服器喺 `.env`(gitignore)設一次即指向 RDS,密碼唔入 repo。
- **為甚麼**:用戶要求唔好喺 compose/override 硬編碼密碼,要由環境檔取值。

### 生產「冇數據」排查
- **做**:排錯鏈 — login 頁 404 → sitemap 空 → health「db up」(連住隻空庫)→ printenv 見 DATABASE_URL 指去本機 postgres 且密碼空 → 伺服器缺 `.env.local` 令 `docker compose up` 失敗 → 補齊 `.env`(RDS URL)+ `.env.local`(HANGS_*/TRUSTED_PROXY_HOPS)後 app 連上 RDS;外部驗證:文章 sitemap 121、page sitemap 24(含 login)、login 頁 200、首頁出到最新文章、news 詳情正常(5158dc8 修復已上線)。
- **為甚麼**:每次改動都經 curl sitemap/health 由外部驗證實際狀態,唔好淨係信「改完了」;本機 postgres 空庫 seed 亦因容器內無 posts.json 而跳過,進一步印證要直接連 RDS。

### 媒體上 OSS(死圖修復)
- **做**:`npm run upload:media` 上傳 1438 個媒體檔(1.55GB)到 OSS bucket `ite-teacher-fold`(key 前綴 `aaronwai/data/uploads`),成功 1438/1438。
- **為甚麼**:DNS 已切去新站,舊站 fallback(aaronwai.com 302)會指向自己變死 loop;媒體必須上 OSS,前台 `/wp-content/uploads/*` 302 到 OSS 先有圖。

### 特色圖片路徑 mojibake 補漏
- **做**:用戶回報「溫泉」「環保餐具的好處」特色圖死圖;排查發現 `content.image_url`/`media.original_path` 路徑欄位仲有 mojibake(DB 存 `/2024/02/åœ–ç‰‡-1.jpg`,OSS 檔名係正確中文「圖片-1.jpg」,兩者唔夾);`fix-mojibake.mjs` 補返呢兩個路徑欄位(commit 43e5cc9),喺伺服器 app 容器內直接跑修復 RDS **66 欄位**;抽查 4 張圖 + 兩篇文章頁全部 200。
- **為甚麼**:修復腳本第一版只覆蓋文字欄位,漏咗路徑欄位;路徑亂碼同 OSS 正確檔名唔夾 → 死圖。以後新欄位加落 TARGETS 前要先 scan 一次。

---

## 待辦 / 下一步

| 事項 | 狀態 |
|---|---|
| RDS `ite_admin` 密碼疑似空 → 控制台重設強密碼 + 更新伺服器 `.env` | 🔴 待用戶處理 |
| NEXT_PUBLIC_SITE_URL rebuild(`.env` 加 `NEXT_PUBLIC_SITE_URL=https://aaronwai.com` → `docker compose build app`) | ⬜ 待做 |
| 舊站 fallback(aaronwai.com 302)功成身退 | ⬜ 等用戶確認舊站可關 |
| 舊 `data/site.sqlite` 刪除(rollback 工件) | ⬜ 等用戶確認無問題 |
