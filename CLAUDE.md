# SDGs 新聞分析器 開發指南

貼上校園新聞的內容或網址，判斷它對應哪幾項 SDG（Next.js 15 + React 19，部署在 Cloudflare Pages，
對外網址 `sdgs.cornhsu.com`）。功能說明、三層判斷是什麼、檔案對照表見
[README.md](README.md) 與 [TECH.md](TECH.md)——那兩份是給使用者與接手者的，這份是開發慣例。

產品的核心承諾是「**不綁卡就零費用**」。下面每一條紅線與上限都是為了守住這句話，
不是效能調校，動之前先讀完理由。

## 指令

- `npm run dev`——**只夠測「貼文字」**。`next dev` 起不了 `functions/`，也沒有 AI／KV 綁定。
- `npm run preview`（`next build && wrangler pages dev`）——**動到 `functions/` 或綁定就必須走這條**。
  這是唯一能在本機跑到真實 Function 行為的方式。
- `npm run deploy`（`next build && wrangler pages deploy --commit-dirty=true`）。
  沒有目錄參數是正常的：產物路徑由 `wrangler.toml` 的 `pages_build_output_dir = "out"` 指定。
- 部署的共通流程（登入、部署前檢查、部署後驗證、Cloudflare 一鍵回滾）在全域 skill
  **`deploy-web`**（`~/.claude/skills/deploy-web/SKILL.md`），不在這裡重複。

**沒有測試、沒有 CI。** 編譯過只代表打包沒壞，不代表判斷邏輯對。
動了 `lib/` 的分數邏輯或 `functions/`，唯一的驗證方式是 `npm run preview` 然後真的分析一篇新聞。

## 線上沒有 Node runtime

`next.config.mjs` 是 `output: 'export'` + `images.unoptimized`——**這是純靜態匯出，
線上不存在任何 Next 程序**。SSR、Route Handlers（`app/api/`）、`next/image` 最佳化、
middleware（Next 的那個）通通不能用，寫了也不會執行。

所有動態邏輯一律走 **Cloudflare Pages Functions**（`functions/`，Workers 執行環境）。
兩個綁定定義在 `wrangler.toml`：

- `AI` → Workers AI，用 `@cf/baai/bge-m3` 算語意向量
- `USAGE_KV` → KV，只存「當日呼叫計數」

`functions/_middleware.js` 跑在**所有請求之前**（含 `/api/*`），把平台原生的
`sdgs-news.pages.dev` 301 轉到 `sdgs.cornhsu.com`。
⚠ 它**比對完整主機名，不是 `.pages.dev` 結尾**——這是刻意的：預覽部署的網址長得像
`<hash>.sdgs-news.pages.dev`，要留著能開，否則上線前沒辦法先看預覽版。
別「順手」把它改成後綴比對。

## 🔴 金鑰紅線：絕對不要在伺服器設 AI 金鑰

Gemini 走「**使用者自帶金鑰、存自己瀏覽器的 localStorage**」，
分析時由瀏覽器**直接**打給 Google，金鑰完全不經過我們的伺服器（`lib/geminiClient.js`、`lib/keyStore.js`）。

**絕對不要在 Cloudflare 設 `GEMINI_API_KEY` 之類的伺服器端 AI 金鑰環境變數。**
一設下去，全世界的訪客就變成共用你的金鑰、由你付錢——而且不會有任何錯誤訊息告訴你。
README 與 TECH.md 都寫了這條警告，**部署時看到「好像少設了一個變數」不要順手補上，那是刻意留空的**。

（`JINA_API_KEY` 是例外，那是給 `/api/fetch` 閱讀模式備援用的，設在 Cloudflare Pages Secret，
不是 AI 判斷金鑰，額度用完只會讓「貼網址」降級成「請改貼文字」。）

**這個 repo 也刻意不放 `.env` 範本**——理由見下面「地雷」那節。
`scripts/build-sdg-embeddings.mjs` 裡的 `process.env.CLOUDFLARE_*` 不是反例：
那是只在自己電腦上跑的離線工具，`scripts/` 不會被 `next build` 打包、線上也沒有 Node 可以跑它。

## 兩個端點的每日上限（2026-08-25／26 補上）

這兩支是**沒有驗證、對全世界開放**的端點，不設上限就是一個開放代理 + 免費 AI 服務。

| 端點 | `DAILY_CAP` | 計數單位 | 其他限制 |
|---|---|---|---|
| `functions/api/embed.js` | **900** | **段數**（`texts.length`） | `MAX_TEXTS = 4`、`MAX_TEXT_LEN = 8000` |
| `functions/api/fetch.js` | **100** | 請求數 | `MAX_URL_LEN = 2048`、擋內部位址 |

幾個一定要知道的理由：

- **embed 的計數單位是「段數」不是「請求數」**。改回請求數就等於沒有上限——
  一個請求夾帶一萬段也只計 1 次。正常前端只送 1 段、且截到 4000 字
  （`lib/localSemantic.js` 的 `text.slice(0, 4000)`），`MAX_TEXTS = 4` 是留餘裕，超出一律當壞客戶端擋掉。
- **900 + 100 = 1000，這兩個數字要一起算**：KV 免費方案是每天 1,000 次寫入。
  要調高其中一個，必須同時看另一個，否則會撞到 KV 額度、連計數器都寫不進去（等於上限失效）。
- **`fetch.js` 擋 IP 字面量／localhost／`.local`／`.internal` 是防禦縱深，不是主要防線**
  （Workers 平台本身連不到私有網段）。IP 一律擋是刻意從簡：正常新聞網址都是網域名，
  擋掉整類就不必維護私有網段清單。
- **計數時機兩邊刻意不同**：`embed.js` 只在 AI 呼叫**成功後**才 +N；
  `fetch.js` **不論成敗都 +1**，因為代抓失敗時很可能已經燒掉一次 Jina 呼叫。
- KV 的鍵是 `embed:YYYY-MM-DD` / `fetch:YYYY-MM-DD`，**以 UTC 日期切**（不是台灣時間），
  `expirationTtl` 172800 自動清。使用者反映「上限提早／延後重置」時先想到這件事。

### 已知取捨：計數沒有原子性

先讀後寫，並發下會少算。**這是刻意接受的**——用「上限遠低於實際額度」的安全邊際吸收誤差
（900 段遠低於每天 10,000 Neurons）。要嚴格擋得換成 Durable Object，對這個站不划算。
不要為了「修掉這個 race」引入 DO 而讓架構變重。

`embed.js` 失敗時**只回固定錯誤碼、不轉傳原始訊息**（2026-08-27）：
Workers AI 的錯誤字串可能帶模型名與額度狀態，而前端只看狀態碼就切本機模型，message 本來就沒人讀。

## 地雷

### 改了 `SDG_DESCRIPTIONS` 就要重跑 `scripts/build-sdg-embeddings.mjs`

17 項 SDG 的雲端向量已預先算好（`{"model":"@cf/baai/bge-m3","dim":1024}`），
執行時只算「這篇新聞」一個向量再做 cosine similarity——這是省額度的關鍵。

⚠ **但雲端路徑用的是這份烘焙好的 JSON，本機路徑（MiniLM）卻是每次即時重算 `sdgTexts()`。**
所以改了 `lib/sdgs.js` 的 `SDG_DESCRIPTIONS` 或 `name`：本機路徑立刻跟上，**雲端路徑不會**，
兩條路的判斷結果會悄悄不一致，而且**不會有任何錯誤**，只是分數變得有點怪。

**所以改完 `lib/sdgs.js` 一定要回來重跑產生器**（2026-08-26 補上，在那之前是用 `node -e` 一次性跑的）：

```bash
# 沒有 API Token 的話：另開終端機跑 npm run preview，然後
node scripts/build-sdg-embeddings.mjs --endpoint=http://localhost:8788/api/embed
# 有 API Token（Account → Workers AI → Read）的話直接：
CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… node scripts/build-sdg-embeddings.mjs
```

`--check` 只比對不寫檔，可以用來確認「JSON 跟現在的描述文字還對得上嗎」。
**目前的 JSON 就是這支跑出來的，所以 `--check` 應該回報誤差 0**；
出現非 0 就代表有人改了描述卻沒重跑。

腳本刻意 `import { sdgTexts }`（`lib/localSemantic.js` 已 export），不自己複製一份組字串的邏輯——
複製就是這個 bug 的來源。換掉 bge-m3 一樣要重跑；`model` 欄位只是註記，程式不會驗。

### `npm run dev` 下的語意模式會靜默下載 120MB 模型

`next dev` 沒有 `/api/embed`，`classifySemantic` 的 `res.ok` 為假就直接落到瀏覽器本機 MiniLM
（`lib/localSemantic.js`）。畫面上只會出現「已自動改用本機模型」的提示，看起來像正常降級，
其實是你根本沒測到雲端路徑。**要驗雲端語意一定要 `npm run preview`。**

### Gemini 的 `score >= 40` 寫在兩個地方

`lib/prompt.js` 的提示語叫模型「只回傳 score >= 40」，`lib/geminiClient.js` 又 `.filter(r => r.score >= 40)` 一次。
提示語只是請求、過濾才是保證，所以兩個都要留；**要改門檻必須兩處一起改**，只改一邊會得到不一致的行為。

語意層的門檻是另一組：`lib/localSemantic.js` 的 `ABS_FLOOR = 0.4`（絕對下限）、
`REL_DELTA = 0.08`（與最高分的容許差距）、`MAX_RESULTS = 4`，雲端與本機共用 `finalize()`。
跟 Gemini 的 40 分沒有關係，別互相「統一」。

### Gemini 模型清單是動態偵測的

`getCandidateModels()` 會即時問 Google ListModels、用 `scoreModel()` 排序挑最新的 flash，
`FALLBACK_MODELS` 只是連不到時的靜態後備。所以**「模型換代了要改程式」通常是假需求**，
排序規則壞了才需要動 `scoreModel()`。快取只在同一個分頁的 session 內。

### 這個 repo 不用 `.env` 檔，`.env.local.example` 已刪除（2026-08-26）

全 repo **沒有任何一處讀 `process.env`**（`app/`、`lib/`、`functions/` 都沒有），
唯一的例外是 `scripts/build-sdg-embeddings.mjs`，那是只在自己電腦上跑的離線工具，
讀的是**本機 shell** 的 `CLOUDFLARE_*`，不會被打包也不會上線。

原本的 `.env.local.example` 教人把 Gemini 金鑰填進 `.env.local`，
但那把金鑰**不會被任何程式讀到**——它跟上面的「金鑰紅線」正好相反，
留著只會讓下一個人（或 AI）以為架構是「伺服器端共用金鑰」，進而順手去 Cloudflare 設 `GEMINI_API_KEY`。
所以直接刪掉範本，不留「改寫成警告」的版本：**檔案存在本身就是一種「請填我」的暗示**。

兩把金鑰真正的位置：

| 金鑰 | 放哪 | 誰讀 |
|---|---|---|
| `GEMINI_API_KEY` | **使用者自己瀏覽器的 localStorage** | `lib/keyStore.js` → `lib/geminiClient.js`（瀏覽器直接打給 Google） |
| `JINA_API_KEY` | Cloudflare Pages Secret（Workers 綁定） | `functions/api/fetch.js` 的 `env.JINA_API_KEY` |

⚠ `wrangler pages dev` 會把本機 `.env.local` 當成 secret 注入本機 Worker
（啟動訊息會印 `Using secrets defined in .env.local` 並列出欄位）。**這不代表線上有讀它**——
線上根本沒有這個檔。看到那行不要以為「原來程式有用到」。`.gitignore` 已含 `.env*.local`。

**2026-08-27 收尾**：連本機那份 `.env.local` 也刪了（裡面躺著一把沒有任何程式讀的
Gemini 金鑰，已另行撤銷）。刪之前確認過 `git log --all -S` 零命中——**從未進過版控**。
刪完實測 `npm run preview`，綁定清單只剩 `env.USAGE_KV` 與 `env.AI` 兩個該有的，
那行會誤導人的 secrets log 也消失了。

**所以：如果你哪天在這個 repo 看到 `.env.local` 或任何 `.env` 範本，那是有人加回來的，
不是本來就該有的。** 這個 repo 的設計是零伺服器端 AI 金鑰。

### `.wrangler/` 是本機狀態

2026-08-23 已移出版控並加進 `.gitignore`。看到它出現在 `git status` 就是 ignore 沒生效，不要重新加回去。

## 套件：整批升級，不要 `npm audit fix`

### ⚠ 還是不要在這個 repo 跑 `npm audit fix`

2026-08-11 踩過：它會在你沒準備好的時候把 `wrangler` / `miniflare` 換大版本。
那兩個是**唯一的部署工具與本機 Functions 引擎**——壞掉等於既不能部署、也不能在本機驗證，
而這個 repo 沒有測試可以接住你。要升級就**手動改 `package.json` 的版本範圍、整批升**，
升完一定 `npm run preview` 實際分析一篇新聞。

要修單一遞移相依請用 `package.json` 的 **`overrides`**：`protobufjs`（onnxruntime-web 帶進來）、
`postcss`（next 15 釘死 8.4.31，有 high advisory，只在建置期跑）都是這樣精準修掉的。

### 2026-12-29 已整批升級，`npm audit` 為 0

8 月留下的觸發點「等 miniflare 5.x 脫離 alpha」已成立（miniflare 5.x 成為 npm `latest`，
wrangler 4.177.0 依賴它），於是一起升：next 15.5.31、wrangler 4.177.0（miniflare 5）、
@huggingface/transformers 4.4.0（連帶 onnxruntime 1.31.1、sharp 0.35.6、adm-zip 0.6.3），
加上 `postcss` override。GitHub 上 54 筆 Dependabot 警示（含 next 一筆 critical）、
`npm audit` 全部歸零。

當時實測：`npm run build` 通過；`npm run preview` 底下首頁 200、`/api/embed` 經 Workers AI
回 1024 維向量、`/api/fetch` 抓得到網頁且仍擋內部位址；介面「貼文字」分析走雲端 bge-m3
判出 SDG 13／12／7／4；把 `/api/embed` 弄成失敗後自動退回瀏覽器本機模型
（transformers 4.4.0）也判得出來、無錯誤。

**暴露面的判讀仍然成立**：本站是 `output: 'export'` 純靜態匯出，線上沒有 Next 程序，
next 的 advisory 多半攻擊不到；這次升級是為了不讓警示堆積、下次升級不用跨太大。
next 16 是下一個大版本，**刻意沒跟**（15.x 仍在維護），要升時當成獨立任務做。

## 現況與文件不符（已知，尚未處理）

- **TECH.md 說 `sdgs-news.pages.dev`「仍可用」**——自 2026-08-23 起它會 301 轉到正式網址，
  嚴格說是「仍可連、但會被轉走」。
- **TECH.md 的「套件安全決策（2026-08-11）」是歷史紀錄**：2026-12-29 已整批升級、
  `npm audit` 為 0，現況以 CLAUDE.md 的「套件」一節為準。
- README 說 `npm run deploy` 等同 `wrangler pages deploy out`，實際是
  `wrangler pages deploy --commit-dirty=true`（目錄來自 `wrangler.toml`）。行為相同，寫法不同。

## 收尾慣例

- 動了功能面 → 同步 README 的三層判斷表與檔案結構表、TECH.md 的檔案對照表。
- 動了 `DAILY_CAP`、門檻值、模型名 → README／TECH.md 裡都有寫死的數字，一起改。
- 重大取捨（像上面的「不修 audit」「不上 Durable Object」）→ 寫進這份 CLAUDE.md 的留帳，
  不要只留在 commit message 裡。
