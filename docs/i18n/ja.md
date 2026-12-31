<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · [简体中文](zh-CN.md) · [繁體中文](zh-TW.md) · **日本語** · [Deutsch](de.md) · [Español](es.md) · [Français](fr.md) · [Русский](ru.md)

[**GitHub リリース**](https://github.com/9527SI/n27/releases) · [SHA-256](../releases.md#verify-a-download) · [使用量の比較デモ](https://9527si.github.io/n27/) · [GitHub Marketplace](https://github.com/marketplace/actions/n27-dependency-disk-audit)

# ディスクに TypeScript は何個ありますか？

同じボリューム上の Node プロジェクトで依存ファイルの重複を減らします。ロックファイルと依存バージョンはプロジェクトごとに保持されます。

**グローバルインストールせずに試す。** Node.js 22 以降と npm を使い、プロジェクトの外に作った空のフォルダーで実行します。npm は必要に応じて指定バージョンの CLI をダウンロードし、キャッシュに保存します。

~~~sh
npm exec --ignore-scripts -- @9527si/n27@0.3.0 demo
~~~

一時アプリがすべて **42** を返すことを確認します。ハードリンクに対応したボリュームでは、**By file ID** の行で 2 列の値を比較できます。デモの終了時に N27 が一時アプリと専用ストアを削除します。

まず [N27 Inspect](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-inspect-0.3.0.mjs) をダウンロードし、[SHA-256 を照合](../releases.md#verify-a-download)してください。Node.js 22 以降とこのファイルだけで、オフラインで調べられます。 2 つのパスは `node_modules` があるプロジェクトに置き換えてください。

~~~sh
node n27-inspect-0.3.0.mjs audit --links-only --project-sharing --link-scope --allocation --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --top-packages 5 --redact ../web ../api
~~~

容量の大きいパッケージを探すには、[`scan ../projects --measure --largest-packages 5 --summary`](../audit.md#rank-packages-across-a-folder) でフォルダー内のプロジェクトをまとめて調べます。手元でパッケージ名を確認するときだけ `--package-names` を追加してください。

[`scan ../projects --measure --top 10 --html`](../audit.md#save-a-folder-report) で、パスやパッケージ名を含まないオフラインレポートを作成できます。出力は新しい HTML ファイルに保存してください。終了コード 2 はスキャンが不完全なことを示します。

スキャン対象に `archive` フォルダーがあり、調査から外したい場合は [`--exclude archive`](../audit.md#exclude-project-folders) を追加します。複数のフォルダーを除外するには、このオプションを繰り返します。

内容を比較するときに [`--max-read-bytes 67108864`](../audit.md#limit-content-reads) を付けると、プロジェクトとストアを合わせてハッシュ計算のために読み取る量を 64 MiB に制限できます。次の読み取りで上限を超える場合は、レポートを出力せずに停止します。

[Inspect のコマンド一覧](../inspect.md) · [完全版 CLI のインストール](../../README.md#installation)

Node.js 22 以降で `n27` コマンドが未使用なら、[npm](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) から正式版をインストールできます。

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
n27 demo
~~~

**[Codex と Claude Code で N27 を使う](../agents.md)** · [アシスタント別にコマンドとプロンプトをコピー](https://9527si.github.io/n27/#agents)

alpha.13 以降のフル版 CLI で `n27 skill install` を実行して内容を確認し、`n27 skill install --apply` で Codex 用のスキルを導入します。Claude Code の場合は `--agent claude` を追加します。`n27 scan ./projects --measure` はファイルを変更せずに依存関係の容量を集計します。パスは既定で非表示です。

alpha.15 以降では、[`n27 scan ./projects --measure --package typescript`](../audit.md#find-one-package-across-projects) でファイルの内容を読まずに、TypeScript のフォルダーがあるプロジェクト数と共有バイト数を確認できます。

### ソースから実行する

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --top-packages 5 ../web ../api
node bin/n27.mjs audit --package typescript ../web ../api
~~~

[`--top-packages 5`](../audit.md#rank-packages) で重複分の大きいパッケージを確認できます。複数の名前にまたがる重複は別に集計します。`--redact` でパッケージ名を隠せます。

[Windows 上の 3 つのテストプロジェクト](../performance.md#file-sharing)では、ハードリンクによりファイル ID ごとの合計が 67.69 MiB から 22.59 MiB に減りました。外部ストアは集計対象外です。実際の空き容量はファイルシステムにより異なります。

## クイックスタート

フル版の CLI があれば、`n27 demo` で一時プロジェクトを作成し、コピーとハードリンクをオフラインで比較できます。

Node.js 22 以上が必要です。N27 のソースディレクトリでターミナルを開きます。デモは一時プロジェクトを二つ作り、最初はオンライン、次はオフラインでインストールします。

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

Node が `true` を表示した後にディスク監査の結果が出ます。初回はインターネット接続が必要です。

![Windows での実行例](../assets/n27-terminal-demo.svg)

### 手順を一つずつ試す

サンプルで、ファイルの共有を確認し、監査の数値の読み方を学べます。 [二つのプロジェクトの例](../quick-start.md)

## 主なコマンド

GitHub の完全版 0.3.0 で `n27 optimize ./projects --preview` を使うと、復元データを含む差分を見積もれます。`n27 demo --share` はオフラインのデモです。[共有と復元](../optimize.md) · [復元データを含む npm 環境での実測](../performance.md#existing-npm-installs)

次のコマンドは対象プロジェクトのルートで実行します。短いコマンドを使う場合は、先に N27 のソースで `npm link --ignore-scripts` を実行します。

| CLI | 用途 |
| --- | --- |
| `n27 install` | 現在のプロジェクトの依存をインストール。 |
| `n27 doctor --prod` → `n27 install --prod` | 新しいデプロイ用コピーを確認し、pnpm ロックファイルを固定して開発用依存を省く。 |
| `n27 doctor --prod --no-optional` → `n27 install --prod --no-optional` | [任意の依存関係を省く](../migration.md#optional-dependencies)。新しいデプロイ用コピーで動作を確認。 |
| `n27 audit --links-only --package typescript --max-unique-file-bytes 0 ./runtime` | alpha.7 以降では[ファイル ID ごとのサイズ制限](../audit.md#limit-total-file-size)でデプロイ先に残ったコンパイラを検出できます。 |
| `n27 add is-odd@3.0.1 -E` | 依存パッケージを追加し、バージョンを固定。 |
| `n27 audit --children ../projects` | 直下にあるインストール済みプロジェクトだけを監査。 |
| `n27 doctor --redact ../web ../api` | インストール前にプロジェクトの構成、移行の必要性、ストアのボリュームを確認。 |
| [`n27 doctor --installed --redact ../web`](../migration.md#check-installed-dependencies) | インストール済みの pnpm プロジェクトで必須の直接依存を確認。外部リンクの参照先は別途確認してください。alpha.12 以降。 |
| `n27 audit [project ...]` | 一つ以上のフォルダーを読み取り専用で監査。 |
| `n27 audit --top 5 ../web ../api` | 重複バイト数が多い順に上位 5 グループを表示。 |
| `n27 audit --package typescript ../web ../api` | インストール済みの TypeScript のみを比較します。 |
| `n27 audit --html --top 5 ../web ../api` | 名前とパスを省いたオフラインレポートを出力します。 |
| `n27 backups --measure --redact` | npm のバックアップを検証し、元の依存関係の容量を測ります。 |
| `n27 backups --compare --redact` | alpha.10 以降では、現在の依存関係とバックアップを比較し、共有ファイルを一度だけ数えます。 |
| `n27 install --import-method clone-or-copy` | 新しい作業コピーで独立したファイルを使います。 |
| `n27 audit --links-only ../web ../api` | ファイル内容を読まずにハードリンクを集計。 |
| `n27 audit --links-only --largest-packages 5 ../web ../api` | 容量の大きなパッケージを表示。各ファイル ID は 1 回だけ集計。 |
| `n27 audit --links-only --project-sharing ../web ../api` | [プロジェクト間の共有](../audit.md#compare-sharing-across-projects)と各プロジェクトだけにあるファイルのサイズを確認できます。 alpha.12 以降は `--links-only` を `--include-store ../store --compare-store` に替えると、ストアと内容が同じ別ファイルをプロジェクト別に確認できます。 |
| `n27 audit --links-only --link-scope ../web` | [対象外にもハードリンクがあるファイル](../audit.md#check-for-links-outside-a-scan)を集計。 |
| `n27 audit --links-only --include-store ../store ../web` | [プロジェクトと pnpm ストアをまとめて計測](../audit.md#include-a-shared-store)。共有ファイルは 1 回だけ集計。 |
| `n27 audit --links-only --include-store ../store --max-combined-bytes 262144000 ../web` | プロジェクトと指定ストアの合計を 250 MiB に制限します。alpha.10 以降で利用できます。 |
| `n27 audit --redact --json ../web ../api` | プロジェクトとファイルのパスを伏せたレポートを出力。 |
| `n27 refs --package is-number ../web ../api` | 直接依存と間接依存を確認。 |
| `n27 refs --why is-number ../web` | 直接依存から対象パッケージまでの経路例を確認。 |
| `n27 install --offline --frozen-lockfile` | 準備済みのストアと既存のロックファイルを使ってオフラインでインストール。 |
| `n27 store path` | 現在のプロジェクトが使用するストアを表示。 |
| `n27 audit --include-store ../store --compare-store --progress ../web` | 同じボリューム上のストアと内容が等しい別ファイルを検出し、進捗を表示します。alpha.11 以降。 |
| [`n27 audit --include-store ../store --compare-store --largest-packages 5 ../web`](../audit.md#store-matches-by-package) | 容量の大きい上位 5 パッケージについて、ストアと内容が同じ別ファイルのサイズをパッケージ別に表示します。alpha.12 以降。 |
| `n27 audit --links-only --package typescript --expect-folder absent ../runtime` | 実行用ディレクトリに間接依存も含めて TypeScript が入っていないことを確認します。alpha.11 以降。 |
| [`n27 runtime ../runtime`](../migration.md#prepare-an-offline-runtime) | alpha.11 以降のフル版 CLI では、新しいディレクトリに本番用の依存関係をオフラインでインストールできます。pnpm 10 のロックファイルを持つ単独のプロジェクトと、ストアに保存済みのレジストリパッケージが必要です。ビルド成果物を追加して動作を確認してください。 |
| `n27 demo` | 手元のプロジェクトを使わず、コピーとハードリンクをオフラインで比較。alpha.10 以降で利用できます。 |
| `n27 lock` | 依存関係をインストールせず、最初の pnpm ロックファイルを作成。alpha.10 以降で、ロックファイルも `node_modules` もない新規プロジェクトが対象です。 |
| `n27 import` | 元ファイルを残して npm ロックファイルを取り込み。 |

## 設計

N27 は pnpm でインストールします。同じボリューム内で等しい内容のファイルを共有でき、プロジェクトのバージョンは独立します。監査はファイルを削除しません。

![設計図](../assets/n27-shared-versions.svg)

## 既存プロジェクトを移行する前に

> [npm からの移行](../migration.md#preview-then-decide)には alpha.10 以降を使い、Windows では長いディレクトリ名を指定してください。元の環境はバックアップとして残してください。

先に移行ガイドを確認し、クリーンなコピーで試します。別ボリュームではコピーになる場合があります。アルファ版ではインストール時のスクリプトは無効です。 [移行ガイド](../quick-start.md#migrate-an-npm-project)

## フィードバックと貢献

メンテナー: [9527SI](https://github.com/9527SI). 不具合・機能提案のテンプレートを利用してください。 [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## バージョンとライセンス

ソース版 `0.3.0` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE) · [API](../api.md) `@9527si/n27` · CLI `n27`
