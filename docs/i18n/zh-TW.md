<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · [简体中文](zh-CN.md) · **繁體中文** · [日本語](ja.md) · [Deutsch](de.md) · [Español](es.md) · [Français](fr.md) · [Русский](ru.md)

[**GitHub 預覽版 0.1.0-alpha.3**](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.3) · [SHA-256](../releases.md#verify-a-download)

# N27 是什麼？

N27 讓同一磁碟區的 Node 專案共用相同的相依套件檔案。每個專案仍保有自己的鎖定檔和版本。

只需 Node.js 22 以上即可從原始碼掃描既有專案。安裝功能另需執行下方的設定步驟。 [安裝總覽](../../README.md#installation)

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
~~~

## 快速開始

需要 Node.js 22 以上。在 N27 原始碼目錄開啟終端機。示範會建立兩個暫存專案；第一個連線安裝，第二個使用共用儲存區離線安裝。

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

看到 `true` 就表示套件已安裝並可執行，接著會顯示磁碟稽核結果。第一次需要網路。此 Alpha 由原始碼安裝，尚未發佈到 npm。

![Windows 實測終端機](../assets/n27-terminal-demo.svg)

### 逐步試用

雙專案示範會顯示兩個專案共用的檔案，以及如何解讀稽核結果。 [雙專案示範](../quick-start.md)

## 常用指令

下列指令在目標專案根目錄執行。可先在 N27 原始碼目錄執行 `npm link --ignore-scripts`，或依手動示範直接使用 Node 入口。

| CLI | Action |
| --- | --- |
| `n27 install` | 安裝目前專案的相依套件。 |
| `n27 add is-odd@3.0.1 -E` | 新增套件並固定直接相依的版本。 |
| `n27 audit --children ../projects` | (原始碼版) 唯讀檢查指定目錄下一層已安裝的專案。 |
| `n27 doctor --redact ../web ../api` | 安裝前檢查目錄、遷移需求與共用儲存區是否同卷。 |
| `n27 audit [project ...]` | 唯讀檢查一或多個專案。 |
| `n27 audit --top 5 ../web ../api` | 依重複位元組列出前五組檔案。 |
| `n27 audit --links-only ../web ../api` | 只統計硬連結，跳過檔案內容。 |
| `n27 audit --redact --json ../web ../api` | 匯出隱藏專案與檔案路徑的報告。 |
| `n27 refs --package is-number ../web ../api` | 列出直接與間接相依關係。 |
| `n27 install --offline --frozen-lockfile` | 以既有鎖定檔和已填入套件的儲存區離線安裝。 |
| `n27 store path` | 顯示目前專案使用的共用儲存區。 |
| `n27 import` | 匯入 npm 鎖定檔並保留原檔。 |

## 設計理念

只共用檔案，不合併相依樹。N27 目前由 pnpm 安裝，相同磁碟區可共用檔案，不同版本仍可並存。稽核不會刪除檔案。

![設計示意圖](../assets/n27-shared-versions.svg)

## 遷移既有專案前

先用乾淨的副本，並閱讀遷移說明。跨磁碟區可能改用複製；目前不執行安裝的生命週期指令碼。 [遷移說明](../quick-start.md#migrate-an-npm-project)

## 回饋與貢獻

維護者: [9527SI](https://github.com/9527SI). 請使用缺陷回報或功能建議範本。 [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## 版本與授權

原始碼版 `0.1.0-alpha.4` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE). 尚未發佈至 npm 套件庫。
