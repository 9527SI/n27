// Keep the command examples identical across locales. Only descriptions vary.
export const examples = {
  scan: ['n27 scan ./projects --json', 'n27 scan ./projects --summary --json', 'n27 scan ./projects --measure --progress', 'n27 scan ./projects --measure --top 10', 'n27 scan ./projects --duplicates --max-depth 4', 'n27 scan ./projects --duplicates --top-copies 10', 'n27 scan ./projects --measure --package typescript'],
  audit: [
    'n27 audit --top 5 ./web ./api',
    'n27 audit --links-only --largest-packages 10 ./web ./api',
    'n27 audit --top-packages 10 ./web ./api',
    'n27 audit --progress --json --redact ./web ./api',
    'n27 audit --html --top 10 ./web ./api',
    'n27 audit --children --links-only ../projects',
    'n27 audit --links-only --link-scope ./web',
    'n27 audit --links-only --project-sharing ./web ./api',
    'n27 audit --links-only --include-store ../store ./web ./api',
    'n27 audit --lookup-store ../store --project-sharing --package typescript --redact ./web ./api',
    'n27 audit --include-store ../store --compare-store --package typescript --max-store-copy-bytes 0 ./web',
    'n27 audit --include-store ../store --max-combined-bytes 262144000 ./web ./api',
    'n27 audit --package typescript --redact --json ./web',
    'n27 audit --max-duplicate-bytes 104857600 --redact ./web ./api',
    'n27 audit --links-only --package typescript --expect-folder absent ./runtime',
    'n27 audit --links-only --package typescript --expect-folder present --max-unique-file-bytes 26214400 ./web ./api',
  ],
  backups: ['n27 backups --measure ./web', 'n27 backups --compare --redact --json ./web'],
  doctor: ['n27 doctor --redact ./web ./api', 'n27 doctor --installed --redact ./web', 'n27 doctor --prod ./runtime', 'n27 doctor --prod --no-optional ./runtime', 'n27 doctor --children --json ../projects'],
};

export const topics = {
  en: {
    scan: 'Find package.json directories under one explicit folder. Add --measure for sizes or --duplicates to compare content. Paths stay hidden unless you pass --paths. A drive root also needs --volume. Exit 2 means a partial scan. Use --top N to rank by bytes linked only within one project. Use --top-copies N with --duplicates for extra copies. Use --package NAME to measure one package. Use --summary for totals without project rows.',
    audit: 'Measure installed files without writing. --links-only skips hashing. --redact hides paths. Exit 2 for a failed limit or --expect-folder check. --link-scope counts files with hard links outside the scan. --project-sharing shows how many bytes each project shares with the others. --include-store PATH counts a selected pnpm 10 store separately. --compare-store hashes files to verify separate project copies against the store. --max-combined-bytes sets a limit on projects and that store together. --largest-packages ranks packages by file size after counting hard links once. --top-packages ranks extra copies. --progress writes anonymous counts to stderr.',
    backups: 'Check saved npm manifests and locks without restoring files. --measure counts retained original dependencies. --compare counts active, shared and backup-only bytes. Keep backups private.',
    doctor: 'Check the project layout and store volume before installing. A blocked project sets exit code 1. Add --installed to check required direct pnpm packages without opening external targets.',
  },
  'zh-CN': {
    scan: '只读查找指定目录下含 package.json 的项目。--measure 统计大小，--duplicates 比对内容。默认隐藏路径，--paths 才显示。扫描盘根还需 --volume。退出码 2 表示扫描不完整。 --top N 按仅在本项目内有链接的文件大小排序。 用 --duplicates --top-copies N 按独立重复副本排序。 加 --package NAME 只统计一个包。 --summary 仅显示汇总。',
    audit: '只读统计已安装的依赖。--links-only 跳过内容比对，--redact 隐藏路径。 超出上限或未通过 --expect-folder 逐项目目录检查时，退出码为 2。 --link-scope 统计在扫描范围外还有硬链接的文件。 --project-sharing 显示各项目之间通过硬链接共享的大小。 --include-store 路径 可单独计量指定的 pnpm 10 仓库。 --compare-store 会读取文件内容，核对与仓库内容一致的项目独立副本。 --max-combined-bytes 限制项目与指定仓库去重后的合计大小。 --largest-packages 按文件 ID 去重后的大小排名，--top-packages 按重复副本的大小排名。 --progress 将不含路径的进度写到标准错误流。',
    backups: '只读核对备份中的 npm 清单和锁文件。--measure 统计保留的原依赖大小。--compare 分别统计当前依赖独有、两边共享和备份独有的大小。请勿公开备份。',
    doctor: '安装前检查项目布局和仓库所在卷。若存在阻塞项，退出码为 1。 加上 --installed 可核对 pnpm 已安装的必需直接依赖，不打开外部链接目标。',
  },
  'zh-TW': {
    scan: '唯讀尋找指定資料夾中含 package.json 的專案。--measure 統計大小，--duplicates 比對內容。預設隱藏路徑，--paths 才顯示。掃描磁碟根目錄還需 --volume。結束碼 2 表示掃描不完整。 --top N 依所有連結都在同一專案內的檔案大小排序。 用 --duplicates --top-copies N 依獨立重複副本排序。 加 --package NAME 只統計一個套件。 --summary 只顯示彙總。',
    audit: '以唯讀方式統計已安裝的相依套件。--links-only 跳過內容比對，--redact 隱藏路徑。 超過上限或未通過 --expect-folder 逐專案目錄檢查時，結束代碼為 2。 --link-scope 統計在掃描範圍外還有硬連結的檔案。 --project-sharing 顯示各專案之間透過硬連結共用的大小。 --include-store 路徑 可單獨計量指定的 pnpm 10 儲存區。 --compare-store 會讀取檔案內容，核對與儲存區內容相同的專案獨立副本。 --max-combined-bytes 限制專案與指定儲存區去重後的總大小。 --largest-packages 依檔案 ID 去重後的大小排名，--top-packages 依重複副本的大小排名。 --progress 將不含路徑的進度寫到標準錯誤輸出。',
    backups: '唯讀檢查備份中的 npm 清單與鎖定檔。--measure 統計保留的原始相依套件大小。--compare 分開計算目前相依套件獨有、兩邊共用及備份獨有的大小。請勿公開備份。',
    doctor: '安裝前檢查專案結構和儲存區所在的磁碟區。若有阻擋項目，結束代碼為 1。 加上 --installed 可檢查 pnpm 已安裝的必要直接相依套件，不開啟外部連結的目標。',
  },
  ja: {
    scan: '指定フォルダー内の package.json を検索。--measure はサイズを集計し、--duplicates は内容を比較します。パス表示には --paths、ドライブ全体には --volume が必要です。終了コード 2 は一部のみの結果です。 --top N でリンクが単一プロジェクト内に限られるファイルの合計サイズ順に表示。 --duplicates --top-copies N で重複コピー順に表示。 --package NAME で対象を一つのパッケージに限定。 --summary で集計のみ表示。',
    audit: 'インストール済みのファイルを読み取り専用で集計します。--links-only は内容の比較を省略し、--redact はパスを隠します。 上限超過または --expect-folder の条件違反で終了コードは 2 です。 --link-scope で対象外にもハードリンクがあるファイルを集計します。 --project-sharing は他のプロジェクトと共有するバイト数を示します。 --include-store パス で指定した pnpm 10 ストアも集計できます。 --compare-store ではファイルを読み、ストアと内容が一致する別ファイルを調べます。 --max-combined-bytes でプロジェクトとストアの合計に上限を設定します。 --largest-packages はファイル ID ごとの合計サイズ順、--top-packages は重複分のサイズ順に表示します。 --progress はパスを含まない進捗を標準エラーに出力します。',
    backups: '保存した npm のマニフェストとロックファイルを読み取り専用で確認します。--measure は元の依存関係の容量を測ります。--compare は現在の依存関係とバックアップで共有する容量と、それぞれのみにある容量を示します。バックアップは非公開にしてください。',
    doctor: 'インストール前にプロジェクト構成とストアのボリュームを確認します。実行を妨げる問題があれば終了コードは 1 です。 --installed で pnpm の必須の直接依存を確認します。外部リンクの参照先は開きません。',
  },
  de: {
    scan: 'Findet Projekte mit package.json im gewählten Ordner. --measure misst Größen, --duplicates vergleicht Inhalte. Pfade erscheinen nur mit --paths. Für ein ganzes Laufwerk ist --volume nötig. Exitcode 2 bedeutet ein Teilergebnis. --top N sortiert nach Bytes mit allen Dateilinks im selben Projekt. --duplicates --top-copies N sortiert nach zusätzlichen Kopien. --package NAME misst nur ein Paket. --summary zeigt nur die Übersicht.',
    audit: 'Liest installierte Dateien ohne Änderungen. --links-only überspringt den Inhaltsvergleich. --redact verbirgt Pfade. Bei überschrittenem Limit oder verletzter --expect-folder-Regel gilt Exitcode 2. --link-scope zählt Dateien mit weiteren Hardlinks außerhalb der Auswahl. --project-sharing zeigt, wie viele Bytes ein Projekt mit anderen teilt. --include-store PFAD misst einen ausgewählten pnpm-10-Store separat. --compare-store vergleicht Dateiinhalte mit dem Store und ermittelt separate Kopien. --max-combined-bytes begrenzt die Summe aus Projekten und Store. --largest-packages sortiert nach Größe und zählt jede Datei-ID einmal. --top-packages sortiert nach der Größe zusätzlicher Kopien. --progress gibt Zähler ohne Pfade auf stderr aus.',
    backups: 'Prüft gesicherte npm-Manifeste und Lockdateien ohne Änderungen. --measure misst die alten Abhängigkeiten. --compare zeigt gemeinsame und jeweils nur in einer Installation vorhandene Bytes. Halte Sicherungen privat.',
    doctor: 'Prüft vor der Installation die Projektstruktur und das Laufwerk des Speichers. Ein blockiertes Projekt führt zu Exitcode 1. Mit --installed die erforderlichen direkten pnpm-Pakete prüfen, ohne externe Linkziele zu öffnen.',
  },
  es: {
    scan: 'Busca proyectos con package.json en la carpeta elegida. --measure mide tamaños y --duplicates compara contenido. --paths muestra rutas. La raíz del volumen requiere --volume. El código 2 indica un análisis parcial. --top N ordena por bytes con todos sus enlaces dentro de un proyecto. --duplicates --top-copies N ordena por copias adicionales. --package NAME mide un solo paquete. --summary muestra solo el resumen.',
    audit: 'Mide los archivos instalados sin modificarlos. --links-only omite la comparación de contenido. --redact oculta las rutas. El código 2 indica un límite superado o un fallo de --expect-folder. --link-scope cuenta los archivos con enlaces físicos fuera del análisis. --project-sharing indica cuántos bytes comparte cada proyecto con los demás. --include-store RUTA mide por separado el almacén de pnpm 10 indicado. --compare-store lee el contenido para verificar copias independientes frente al almacén. --max-combined-bytes limita el tamaño conjunto de proyectos y almacén. --largest-packages ordena por tamaño y cuenta cada ID de archivo una vez. --top-packages ordena por el tamaño de las copias adicionales. --progress muestra el avance sin rutas en stderr.',
    backups: 'Verifica los manifiestos y archivos de bloqueo guardados de npm. --measure mide las dependencias originales. --compare separa los bytes compartidos de los exclusivos de la instalación actual o de las copias. Mantén las copias en privado.',
    doctor: 'Comprueba la estructura del proyecto y el volumen del almacén. Devuelve el código 1 si hay proyectos bloqueados. Usa --installed para comprobar los paquetes directos obligatorios de pnpm sin abrir destinos externos.',
  },
  fr: {
    scan: 'Cherche les projets avec package.json dans un dossier donné. --measure mesure les tailles et --duplicates compare le contenu. --paths affiche les chemins. La racine du volume exige --volume. Le code 2 indique une analyse partielle. --top N classe les projets par octets dont tous les liens restent dans le projet. --duplicates --top-copies N classe par copies supplémentaires. --package NAME mesure un seul paquet. --summary affiche uniquement le bilan.',
    audit: 'Mesure les fichiers installés en lecture seule. --links-only ignore la comparaison du contenu. --redact masque les chemins. Le code 2 indique une limite dépassée ou un échec de --expect-folder. --link-scope compte les fichiers ayant des liens physiques hors sélection. --project-sharing indique le nombre d’octets que chaque projet partage avec les autres. --include-store CHEMIN mesure séparément le magasin pnpm 10 indiqué. --compare-store lit les fichiers pour vérifier les copies distinctes par rapport au magasin. --max-combined-bytes limite la taille cumulée des projets et du magasin. --largest-packages classe les paquets par taille en comptant chaque identifiant de fichier une fois. --top-packages les classe par taille des copies supplémentaires. --progress affiche les compteurs sans chemins sur stderr.',
    backups: 'Vérifie les manifestes et les fichiers de verrouillage npm sauvegardés. --measure mesure les dépendances d’origine. --compare distingue les octets partagés de ceux propres à l’installation active ou aux sauvegardes. Gardez les sauvegardes privées.',
    doctor: 'Vérifie la structure du projet et le volume du magasin. Le code de sortie vaut 1 si un projet est bloqué. Utilisez --installed pour vérifier les dépendances directes requises de pnpm sans ouvrir les cibles externes.',
  },
  ru: {
    scan: 'Ищет проекты с package.json в указанной папке. --measure измеряет размер, --duplicates сравнивает содержимое. --paths показывает пути. Для корня диска нужен --volume. Код 2 означает неполные результаты. --top N сортирует по размеру файлов, все ссылки на которые находятся в одном проекте. --duplicates --top-copies N сортирует по лишним копиям. --package NAME измеряет один пакет. --summary выводит только сводку.',
    audit: 'Считает размер установленных файлов без изменений. --links-only пропускает сравнение содержимого. --redact скрывает пути. Код 2 означает превышение лимита или нарушение условия --expect-folder. --link-scope считает файлы с жёсткими ссылками за пределами выборки. --project-sharing показывает объём общих данных для каждого проекта. --include-store ПУТЬ отдельно учитывает указанное хранилище pnpm 10. --compare-store читает файлы для проверки отдельных копий по содержимому хранилища. --max-combined-bytes задаёт общий лимит для проектов и хранилища. --largest-packages учитывает размер каждого файла один раз по его ID. --top-packages сортирует по объёму лишних копий. --progress выводит счётчики без путей в stderr.',
    backups: 'Проверяет сохранённые манифесты и файлы блокировки npm без изменений. --measure измеряет исходные зависимости. --compare показывает объём общих файлов и файлов, которые есть только в текущей установке или только в резервных копиях. Не публикуйте резервные копии.',
    doctor: 'Проверяет структуру проекта и том хранилища до установки. Если установка заблокирована, код выхода равен 1. С --installed проверяет обязательные прямые зависимости pnpm, не открывая внешние цели ссылок.',
  },
};
