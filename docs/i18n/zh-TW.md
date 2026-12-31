<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · [简体中文](zh-CN.md) · **繁體中文** · [日本語](ja.md) · [Deutsch](de.md) · [Español](es.md) · [Français](fr.md) · [Русский](ru.md)

[**GitHub 正式版**](https://github.com/9527SI/n27/releases) · [SHA-256](../releases.md#verify-a-download) · [互動比較](https://9527si.github.io/n27/zh-CN/) · [GitHub Marketplace](https://github.com/marketplace/actions/n27-dependency-disk-audit)

# 你的硬碟裡有幾份 TypeScript？

N27 讓同一磁碟區的 Node 專案共用相同的相依套件檔案。每個專案仍保有自己的鎖定檔和版本。

**先試用，無需全域安裝。** 使用 Node.js 22 以上版本和 npm，在專案外新建的空資料夾中執行以下指令。npm 會視需要下載指定版本的 CLI 並保留快取。

~~~sh
npm exec --ignore-scripts -- @9527si/n27@0.3.0 demo
~~~

每個暫存應用程式都應傳回 **42**。若磁碟區支援硬式連結，請比較 **By file ID** 這一列的兩個數字。N27 會清除示範用的應用程式和暫存套件庫。

先下載 [N27 Inspect](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-inspect-0.3.0.mjs) 並[核對 SHA-256](../releases.md#verify-a-download)。只要這個檔案和 Node.js 22 以上版本，就能離線檢查已安裝的相依套件。將範例中的兩個路徑換成已有 `node_modules` 的專案。

~~~sh
node n27-inspect-0.3.0.mjs audit --links-only --project-sharing --link-scope --allocation --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --top-packages 5 --redact ../web ../api
~~~

想知道哪些套件佔用最多空間？用 [`scan ../projects --measure --largest-packages 5 --summary`](../audit.md#rank-packages-across-a-folder) 一次檢查整個資料夾。預設隱藏套件名稱，只在需要於本機查看時加上 `--package-names`。

用 [`scan ../projects --measure --top 10 --html`](../audit.md#save-a-folder-report) 產生離線報告，將輸出存成新的 HTML 檔案。報告會隱藏路徑和套件名稱。結束代碼 2 表示掃描不完整。

若要略過掃描目錄下已存在的 `archive` 子目錄，請加上 [`--exclude archive`](../audit.md#exclude-project-folders)。可以重複指定，逐一排除其他子目錄。

比對內容時加上 [`--max-read-bytes 67108864`](../audit.md#limit-content-reads)，專案與儲存區計算雜湊時共用 64 MiB 的讀取上限。下次讀取會超過上限時，N27 會停止，不輸出報告。

[Inspect 指令說明](../inspect.md) · [安裝完整版 CLI](../../README.md#installation)

確認 `n27` 指令名稱尚未使用後，即可用 Node.js 22 以上版本從 [npm](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) 安裝正式版。

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
n27 demo
~~~

**[讓 Codex 和 Claude Code 在新專案共用相依套件](../agents.md)** · [依助手選擇並複製指令與提示詞](https://9527si.github.io/n27/zh-CN/#agents)

從 alpha.13 起，在完整版 CLI 中執行 `n27 skill install` 預覽，再用 `n27 skill install --apply` 安裝 Codex 技能。使用 Claude Code 時加上 `--agent claude`。執行 `n27 scan ./projects --measure` 即可找出專案並統計相依套件大小，預設隱藏路徑，不會變更檔案。

從 alpha.15 起，執行 [`n27 scan ./projects --measure --package typescript`](../audit.md#find-one-package-across-projects)，就能查出哪些專案有 TypeScript 實體目錄、共用了多少位元組，無需讀取檔案內容。

### 從原始碼執行

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --top-packages 5 ../web ../api
node bin/n27.mjs audit --package typescript ../web ../api
~~~

用 [`--top-packages 5`](../audit.md#rank-packages) 找出重複副本占用最多的套件。無法歸給單一套件的檔案會另行統計。加上 `--redact` 可隱藏套件名稱。

在 [Windows 的三個測試專案](../performance.md#file-sharing)中，使用硬連結後，依檔案 ID 去重的大小從 67.69 MiB 降到 22.59 MiB。統計不含外部儲存區，實際可用空間會受到檔案系統影響。

## 快速開始

如果已安裝完整版 CLI，執行 `n27 demo` 就能在暫存專案中離線比較獨立副本與硬式連結。

需要 Node.js 22 以上。在 N27 原始碼目錄開啟終端機。示範會建立兩個暫存專案；第一個連線安裝，第二個使用共用儲存區離線安裝。

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

看到 `true` 代表套件已安裝且可執行，接著會顯示磁碟稽核結果。第一次執行需要網路。

![Windows 實測終端機](../assets/n27-terminal-demo.svg)

### 逐步試用

雙專案示範會顯示兩個專案共用的檔案，以及如何解讀稽核結果。 [雙專案示範](../quick-start.md)

## 常用指令

使用 0.3.0 完整版執行 `n27 optimize ./projects --preview` 可預估共用效益與復原成本。用 `n27 demo --share` 離線測試。[共用與復原](../optimize.md) · [既有 npm 專案扣除復原成本後的實測](../performance.md#existing-npm-installs)

下列指令在目標專案根目錄執行。可先在 N27 原始碼目錄執行 `npm link --ignore-scripts`，或依手動示範直接使用 Node 入口。

| CLI | 用途 |
| --- | --- |
| `n27 install` | 安裝目前專案的相依套件。 |
| `n27 doctor --prod` → `n27 install --prod` | 檢查全新部署副本，依照現有 pnpm 鎖定檔略過開發相依套件。 |
| `n27 doctor --prod --no-optional` → `n27 install --prod --no-optional` | 在全新部署副本中[略過選用相依套件](../migration.md#optional-dependencies)。上線前請測試應用程式。 |
| `n27 audit --links-only --package typescript --max-unique-file-bytes 0 ./runtime` | alpha.7 起支援[依檔案 ID 設定上限](../audit.md#limit-total-file-size)，可發現部署副本中多出的單份編譯器。 |
| `n27 add is-odd@3.0.1 -E` | 新增套件並固定直接相依的版本。 |
| `n27 audit --children ../projects` | 唯讀檢查指定目錄下一層已安裝的專案。 |
| `n27 doctor --redact ../web ../api` | 安裝前檢查目錄、遷移需求與共用儲存區是否同卷。 |
| [`n27 doctor --installed --redact ../web`](../migration.md#check-installed-dependencies) | 檢查已安裝的 pnpm 專案是否缺少必要的直接相依套件。外部連結的目標需另行檢查。從 alpha.12 起提供。 |
| `n27 audit [project ...]` | 唯讀檢查一或多個專案。 |
| `n27 audit --top 5 ../web ../api` | 依重複位元組列出前五組檔案。 |
| `n27 audit --package typescript ../web ../api` | 只比較已安裝的 TypeScript 檔案。 |
| `n27 audit --html --top 5 ../web ../api` | 輸出省略名稱及路徑的離線報告。 |
| `n27 backups --measure --redact` | 檢查 npm 備份並統計保留的相依套件大小。 |
| `n27 backups --compare --redact` | 從 alpha.10 起，可比較目前安裝與原始備份的大小，共用檔案只計算一次。 |
| `n27 install --import-method clone-or-copy` | 在乾淨的專案副本中使用獨立檔案。 |
| `n27 audit --links-only ../web ../api` | 只統計硬連結，跳過檔案內容。 |
| `n27 audit --links-only --largest-packages 5 ../web ../api` | 依大小列出前五個套件，每個檔案 ID 只計一次。 |
| `n27 audit --links-only --project-sharing ../web ../api` | [比較各專案共用的檔案](../audit.md#compare-sharing-across-projects)及各自獨有的大小。 從 alpha.12 起，將 `--links-only` 換成 `--include-store ../store --compare-store`，即可依專案找出內容相同的獨立副本。 |
| `n27 audit --links-only --link-scope ../web` | [檢查範圍外是否還有硬連結](../audit.md#check-for-links-outside-a-scan)。 |
| `n27 audit --links-only --include-store ../store ../web` | [合計專案與 pnpm 儲存區的大小](../audit.md#include-a-shared-store)，共用檔案只計一次。 |
| `n27 audit --links-only --include-store ../store --max-combined-bytes 262144000 ../web` | 限制專案與指定儲存區的合計大小不超過 250 MiB。從 alpha.10 起提供。 |
| `n27 audit --redact --json ../web ../api` | 匯出隱藏專案與檔案路徑的報告。 |
| `n27 refs --package is-number ../web ../api` | 列出直接與間接相依關係。 |
| `n27 refs --why is-number ../web` | 查看從頂層相依套件到目標套件的路徑範例。 |
| `n27 install --offline --frozen-lockfile` | 以既有鎖定檔和已填入套件的儲存區離線安裝。 |
| `n27 store path` | 顯示目前專案使用的共用儲存區。 |
| `n27 audit --include-store ../store --compare-store --progress ../web` | 比對同一磁碟區上的套件庫，檢查內容相同但檔案 ID 不同的副本，並顯示進度。從 alpha.11 起提供。 |
| [`n27 audit --include-store ../store --compare-store --largest-packages 5 ../web`](../audit.md#store-matches-by-package) | 找出最大的五個套件各有多少位元組與套件庫內容相同，卻使用不同的檔案 ID。從 alpha.12 起提供。 |
| `n27 audit --links-only --package typescript --expect-folder absent ../runtime` | 確認執行目錄內沒有安裝 TypeScript，包含間接相依套件。從 alpha.11 起提供。 |
| [`n27 runtime ../runtime`](../migration.md#prepare-an-offline-runtime) | 從 alpha.11 起，完整版可使用本機已快取的套件，在全新目錄離線安裝正式環境相依套件。需要獨立專案與 pnpm 10 鎖定檔。自行加入建置檔案再測試。 |
| `n27 demo` | 離線比較獨立副本與硬式連結，無需指定專案。從 alpha.10 起提供。 |
| `n27 lock` | 建立第一份 pnpm 鎖定檔，先不安裝相依套件。從 alpha.10 起，適用於沒有鎖定檔和 `node_modules` 的新專案。 |
| `n27 import` | 匯入 npm 鎖定檔並保留原檔。 |

## 設計理念

只共用檔案，不合併相依樹。N27 目前由 pnpm 安裝，相同磁碟區可共用檔案，不同版本仍可並存。稽核不會刪除檔案。

![設計示意圖](../assets/n27-shared-versions.svg)

## 遷移既有專案前

> [從 npm 遷移](../migration.md#preview-then-decide)時，請使用 alpha.10 或更新版本。Windows 上請用完整的長目錄名稱，並保留原始安裝的備份。

先用乾淨的副本，並閱讀遷移說明。跨磁碟區可能改用複製；目前不執行安裝的生命週期指令碼。 [遷移說明](../quick-start.md#migrate-an-npm-project)

## 回饋與貢獻

維護者: [9527SI](https://github.com/9527SI). 請使用缺陷回報或功能建議範本。 [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## 版本與授權

原始碼版 `0.3.0` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE) · [API](../api.md) `@9527si/n27` · CLI `n27`
