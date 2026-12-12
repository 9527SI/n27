<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · [简体中文](zh-CN.md) · [繁體中文](zh-TW.md) · **日本語** · [Deutsch](de.md) · [Español](es.md) · [Français](fr.md) · [Русский](ru.md)

[**GitHub プレビュー版 0.1.0-alpha.4**](https://github.com/9527SI/n27/releases/tag/v0.1.0-alpha.4) · [SHA-256](../releases.md#verify-a-download)

# N27 とは？

同じボリューム上の Node プロジェクトで依存ファイルの重複を減らします。ロックファイルと依存バージョンはプロジェクトごとに保持されます。

既存のプロジェクトの監査には Node.js 22 以降だけで十分です。パッケージのインストールには以下の手順でエンジンを準備してください。 [インストール](../../README.md#installation)

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
~~~

## クイックスタート

Node.js 22 以上が必要です。N27 のソースディレクトリでターミナルを開きます。デモは一時プロジェクトを二つ作り、最初はオンライン、次はオフラインでインストールします。

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

Node が `true` を表示した後にディスク監査の結果が出ます。初回はインターネット接続が必要です。アルファ版はソースからインストールします。

![Windows での実行例](../assets/n27-terminal-demo.svg)

### 手順を一つずつ試す

サンプルで、ファイルの共有を確認し、監査の数値の読み方を学べます。 [二つのプロジェクトの例](../quick-start.md)

## 主なコマンド

次のコマンドは対象プロジェクトのルートで実行します。短いコマンドを使う場合は、先に N27 のソースで `npm link --ignore-scripts` を実行します。

| CLI | Action |
| --- | --- |
| `n27 install` | 現在のプロジェクトの依存をインストール。 |
| `n27 add is-odd@3.0.1 -E` | 依存パッケージを追加し、バージョンを固定。 |
| `n27 audit --children ../projects` | (ソース版) 直下にあるインストール済みプロジェクトだけを監査。 |
| `n27 doctor --redact ../web ../api` | インストール前にプロジェクトの構成、移行の必要性、ストアのボリュームを確認。 |
| `n27 audit [project ...]` | 一つ以上のフォルダーを読み取り専用で監査。 |
| `n27 audit --top 5 ../web ../api` | 重複バイト数が多い順に上位 5 グループを表示。 |
| `n27 audit --links-only ../web ../api` | ファイル内容を読まずにハードリンクを集計。 |
| `n27 audit --redact --json ../web ../api` | プロジェクトとファイルのパスを伏せたレポートを出力。 |
| `n27 refs --package is-number ../web ../api` | 直接依存と間接依存を確認。 |
| `n27 install --offline --frozen-lockfile` | 準備済みのストアと既存のロックファイルを使ってオフラインでインストール。 |
| `n27 store path` | 現在のプロジェクトが使用するストアを表示。 |
| `n27 import` | 元ファイルを残して npm ロックファイルを取り込み。 |

## 設計

N27 は pnpm でインストールします。同じボリューム内で等しい内容のファイルを共有でき、プロジェクトのバージョンは独立します。監査はファイルを削除しません。

![設計図](../assets/n27-shared-versions.svg)

## 既存プロジェクトを移行する前に

先に移行ガイドを確認し、クリーンなコピーで試します。別ボリュームではコピーになる場合があります。アルファ版ではインストール時のスクリプトは無効です。 [移行ガイド](../quick-start.md#migrate-an-npm-project)

## フィードバックと貢献

メンテナー: [9527SI](https://github.com/9527SI). 不具合・機能提案のテンプレートを利用してください。 [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## バージョンとライセンス

ソース版 `0.1.0-alpha.5` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE). npm レジストリには未公開です。
