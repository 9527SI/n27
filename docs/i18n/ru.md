<p align="center"><img src="../assets/n27-wordmark.svg" alt="N27" width="300"></p>

[English](../../README.md) · [简体中文](zh-CN.md) · [繁體中文](zh-TW.md) · [日本語](ja.md) · [Deutsch](de.md) · [Español](es.md) · [Français](fr.md) · **Русский**

[**Релизы на GitHub**](https://github.com/9527SI/n27/releases) · [SHA-256](../releases.md#verify-a-download) · [Интерактивное сравнение](https://9527si.github.io/n27/) · [GitHub Marketplace](https://github.com/marketplace/actions/n27-dependency-disk-audit)

# Сколько копий TypeScript хранится на вашем диске?

N27 уменьшает число дубликатов файлов зависимостей между проектами Node на одном томе. У каждого проекта свои версии и собственный файл блокировки.

**Попробуйте без глобальной установки.** Создайте пустую папку вне проектов и выполните в ней команду. Нужны Node.js 22 или новее и npm. При необходимости npm скачает указанную версию CLI и сохранит её в кеше.

~~~sh
npm exec --ignore-scripts -- @9527si/n27@0.3.0 demo
~~~

Каждое тестовое приложение должно вернуть **42**. Если том поддерживает жёсткие ссылки, сравните два значения в строке **By file ID**. После проверки N27 удалит тестовые приложения и их временное хранилище.

Скачайте [N27 Inspect](https://github.com/9527SI/n27/releases/download/v0.3.0/n27-inspect-0.3.0.mjs) и [сверьте SHA-256](../releases.md#verify-a-download). Для первой проверки без доступа к сети нужны только этот файл и Node.js 22 или новее. Укажите пути к двум своим проектам с каталогами `node_modules`.

~~~sh
node n27-inspect-0.3.0.mjs audit --links-only --project-sharing --link-scope --allocation --redact ../web ../api
node n27-inspect-0.3.0.mjs audit --top-packages 5 --redact ../web ../api
~~~

Какой пакет занимает больше всего места? Проверьте всю папку с помощью [`scan ../projects --measure --largest-packages 5 --summary`](../audit.md#rank-packages-across-a-folder). Добавьте `--package-names`, чтобы увидеть имена пакетов на своём компьютере.

Команда [`scan ../projects --measure --top 10 --html`](../audit.md#save-a-folder-report) создаёт автономный отчёт без путей и имён пакетов. Сохраните вывод в новом HTML-файле. Код завершения 2 означает, что сканирование было неполным.

Добавьте [`--exclude archive`](../audit.md#exclude-project-folders), чтобы пропустить подпапку `archive`. Она должна существовать в выбранной папке. Для каждой следующей подпапки укажите параметр ещё раз.

При сравнении содержимого добавьте [`--max-read-bytes 67108864`](../audit.md#limit-content-reads), чтобы прочитать для расчёта хешей не более 64 МиБ суммарно по всем проектам и хранилищу. Если следующее чтение превысит лимит, N27 остановится без отчёта.

[Команды Inspect](../inspect.md) · [Установка полной версии CLI](../../README.md#installation)

Если команда `n27` свободна, установите стабильную версию из [npm](https://www.npmjs.com/package/@9527si/n27/v/0.3.0). Потребуется Node.js 22 или новее.

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
n27 demo
~~~

**[N27 для Codex и Claude Code](../agents.md)** · [Скопировать команды и запросы для своего ассистента](https://9527si.github.io/n27/#agents)

Начиная с alpha.13, полная версия CLI показывает план установки по команде `n27 skill install`. Для настройки Codex выполните `n27 skill install --apply`. Для Claude Code добавьте `--agent claude`. Команда `n27 scan ./projects --measure` измеряет размер зависимостей без изменения файлов. По умолчанию пути скрыты.

С alpha.15 команда [`n27 scan ./projects --measure --package typescript`](../audit.md#find-one-package-across-projects) показывает, в скольких проектах есть папки TypeScript и сколько байтов эти проекты используют совместно. Содержимое файлов не читается.

### Запуск из исходного кода

~~~sh
git clone https://github.com/9527SI/n27.git
cd n27
node bin/n27.mjs audit --top 5 ../web ../api
node bin/n27.mjs audit --top-packages 5 ../web ../api
node bin/n27.mjs audit --package typescript ../web ../api
~~~

[`--top-packages 5`](../audit.md#rank-packages) покажет пакеты с наибольшим объёмом дубликатов. Копии без однозначной привязки к пакету учитываются отдельно. Чтобы скрыть имена, добавьте `--redact`.

В [трёх тестовых проектах на Windows](../performance.md#file-sharing) жёсткие ссылки сократили объём по уникальным идентификаторам файлов с 67,69 до 22,59 МиБ. Внешнее хранилище не учитывалось. Изменение свободного места зависит от файловой системы.

## Быстрый старт

Если у вас полная версия CLI, запустите `n27 demo`. Команда сравнит копии и жёсткие ссылки во временных проектах без подключения к сети.

Требуется Node.js 22 или новее. Откройте терминал в папке исходного кода N27. Демонстрация создаёт два временных проекта: первый устанавливается через сеть, второй — без сети.

~~~sh
npm ci --ignore-scripts
npm run demo
~~~

Node выведет `true`, затем появится результат анализа. Для первого запуска нужен интернет.

![Результат запуска в Windows](../assets/n27-terminal-demo.svg)

### Ручной запуск

В примере показано, какие файлы используются совместно и как читать результаты анализа. [Пример с двумя проектами](../quick-start.md)

## Команды

В полной версии GitHub 0.3.0 команда `n27 optimize ./projects --preview` оценивает экономию с учётом резервной копии. Автономная демонстрация — `n27 demo --share`. [Руководство](../optimize.md) · [Замеры для npm с учётом резервной копии](../performance.md#existing-npm-installs)

Эти команды запускаются в корне целевого проекта. Короткую команду можно подключить заранее через `npm link --ignore-scripts` в папке исходного кода N27.

| CLI | Назначение |
| --- | --- |
| `n27 install` | Установить зависимости текущего проекта. |
| `n27 doctor --prod` → `n27 install --prod` | Проверить новую копию для развёртывания и пропустить зависимости разработки без изменения файла блокировки pnpm. |
| `n27 doctor --prod --no-optional` → `n27 install --prod --no-optional` | [Пропустить необязательные зависимости](../migration.md#optional-dependencies). Проверьте приложение в чистой копии. |
| `n27 audit --links-only --package typescript --max-unique-file-bytes 0 ./runtime` | Начиная с alpha.7, [лимит размера по ID файлов](../audit.md#limit-total-file-size) позволяет обнаружить даже одну копию компилятора в каталоге развёртывания. |
| `n27 add is-odd@3.0.1 -E` | Добавить зависимость и закрепить её версию. |
| `n27 audit --children ../projects` | Проверить установленные проекты в непосредственных подкаталогах. |
| `n27 doctor --redact ../web ../api` | Проверить структуру проекта, необходимость миграции и том хранилища до установки. |
| [`n27 doctor --installed --redact ../web`](../migration.md#check-installed-dependencies) | Проверить обязательные прямые зависимости в установленном проекте pnpm. Цели внешних ссылок проверяйте отдельно. С версии alpha.12. |
| `n27 audit [project ...]` | Проверить один или несколько проектов без изменения файлов. |
| `n27 audit --top 5 ../web ../api` | Показать пять групп с наибольшим объёмом дубликатов. |
| `n27 audit --package typescript ../web ../api` | Сравнить только установленные файлы TypeScript. |
| `n27 audit --html --top 5 ../web ../api` | Создать автономный отчёт без имён и путей. |
| `n27 backups --measure --redact` | Проверить резервные копии npm и измерить объём исходных зависимостей. |
| `n27 backups --compare --redact` | Начиная с alpha.10, сравнить текущие зависимости с резервными копиями и учесть общие файлы один раз. |
| `n27 install --import-method clone-or-copy` | Использовать независимые файлы в чистой копии проекта. |
| `n27 audit --links-only ../web ../api` | Подсчитать жёсткие ссылки без чтения содержимого файлов. |
| `n27 audit --links-only --largest-packages 5 ../web ../api` | Показать самые крупные пакеты. Каждый ID файла учитывается один раз. |
| `n27 audit --links-only --project-sharing ../web ../api` | [Сравнить общие файлы](../audit.md#compare-sharing-across-projects) и объём данных, встречающихся только в одном проекте. С alpha.12 замените `--links-only` на `--include-store ../store --compare-store`, чтобы найти отдельные копии по проектам. |
| `n27 audit --links-only --link-scope ../web` | Показать файлы с [жёсткими ссылками за пределами выборки](../audit.md#check-for-links-outside-a-scan). |
| `n27 audit --links-only --include-store ../store ../web` | [Подсчитать размер проекта и хранилища pnpm](../audit.md#include-a-shared-store). Общие файлы учитываются один раз. |
| `n27 audit --links-only --include-store ../store --max-combined-bytes 262144000 ../web` | Ограничить суммарный размер проектов и выбранного хранилища до 250 МиБ. Доступно с alpha.10. |
| `n27 audit --redact --json ../web ../api` | Экспортировать отчёт без путей к проектам и файлам. |
| `n27 refs --package is-number ../web ../api` | Найти прямые и транзитивные зависимости. |
| `n27 refs --why is-number ../web` | Показать примеры цепочек от прямых зависимостей до пакета. |
| `n27 install --offline --frozen-lockfile` | Установить без сети с готовым хранилищем и существующим файлом блокировки. |
| `n27 store path` | Показать хранилище для текущего проекта. |
| `n27 audit --include-store ../store --compare-store --progress ../web` | Найти отдельные копии файлов из хранилища на том же томе и проследить за ходом проверки. С версии alpha.11. |
| [`n27 audit --include-store ../store --compare-store --largest-packages 5 ../web`](../audit.md#store-matches-by-package) | Проверить, сколько байтов в каждом из пяти крупнейших пакетов приходится на отдельные копии файлов из хранилища. С версии alpha.12. |
| `n27 audit --links-only --package typescript --expect-folder absent ../runtime` | Убедиться, что в каталоге для запуска нет TypeScript даже среди косвенных зависимостей. С версии alpha.11. |
| [`n27 runtime ../runtime`](../migration.md#prepare-an-offline-runtime) | С версии alpha.11 полная CLI устанавливает зависимости для запуска в новый каталог без сети. Нужны отдельный проект с файлом блокировки pnpm 10 и пакеты из реестра в локальном хранилище. Добавьте результаты сборки и проверьте приложение. |
| `n27 demo` | Сравнить копии и жёсткие ссылки без сети во временных приложениях. Доступно с alpha.10. |
| `n27 lock` | Создать первый файл блокировки pnpm без установки пакетов. Начиная с alpha.10, в проекте без файлов блокировки и `node_modules`. |
| `n27 import` | Импортировать файл блокировки npm, сохранив оригинал. |

## Как это работает

N27 использует pnpm для установки. На одном томе одинаковые файлы могут использовать общее место без изменения версий в проектах. Анализ ничего не удаляет.

![Схема](../assets/n27-shared-versions.svg)

## Перед переходом

> Для [перехода с npm](../migration.md#preview-then-decide) используйте alpha.10 или более новую версию. В Windows указывайте длинные имена каталогов. Сохраните копию исходной установки.

Сначала прочтите руководство и проверьте работу в чистой копии. Между томами файлы могут копироваться. В альфа-версии скрипты установки отключены. [Переход](../quick-start.md#migrate-an-npm-project)

## Обратная связь и вклад

Сопровождение: [9527SI](https://github.com/9527SI). Используйте шаблоны для ошибок и предложений. [Bug](../../.github/ISSUE_TEMPLATE/bug_report.yml) · [Feature](../../.github/ISSUE_TEMPLATE/feature_request.yml) · [CONTRIBUTING](../../CONTRIBUTING.md)

## Версия и лицензия

Исходный код `0.3.0` · [CHANGELOG](../../CHANGELOG.md) · [MIT](../../LICENSE) · [API](../api.md) `@9527si/n27` · CLI `n27`
