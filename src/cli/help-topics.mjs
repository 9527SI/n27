import { examples as checks, topics as checkTopics } from './inspect-topics.mjs';

export const examples = {
  ...checks,
  refs: ['n27 refs --package is-number ./web ./api', 'n27 refs --why is-number ./web', 'n27 refs --multiple-versions --children --redact ../projects'],
  install: ['n27 install', 'n27 install --prod', 'n27 install --prod --no-optional', 'n27 install --offline --frozen-lockfile', 'n27 install --import-method clone-or-copy'],
  add: ['n27 add is-odd@3.0.1 -E', 'n27 add typescript@5.9.3 -D -E --import-method auto'],
  import: ['n27 doctor', 'n27 import'],
  lock: ['n27 lock', 'n27 install --prod'],
  demo: ['n27 demo', 'n27 demo --json'],
  store: ['n27 store path'],
};

const engineTopics = {
  en: {
    refs: 'Find direct and transitive users in installed pnpm projects. --redact hides paths, package names and versions. Keep store files intact. --why NAME shows sample routes from top-level dependencies.',
    install: 'Install from the current project. --offline needs a warm store. --frozen-lockfile requires a pnpm lock. Use --migrate only after reviewing the npm backup plan. Use --prod in a fresh deployment copy with a pnpm lockfile. Reinstalls preserve the recorded dependency categories. --no-optional skips optional dependencies with a frozen lockfile. Test runtime features in a fresh copy.',
    add: 'Add a dependency to the current project. -E pins a version, -D adds a development dependency and -O adds an optional dependency.',
    import: 'Convert one npm lockfile to pnpm-lock.yaml for review. Start in a clean copy. An existing pnpm lockfile is never replaced.',
    lock: 'Create the first pnpm lockfile without installing dependencies. Start with a standalone package.json, no lockfiles and no node_modules. Review the result before n27 install --prod. Offline resolution needs cached metadata.',
    demo: 'Compare copies and hard links offline. N27 creates temporary apps and a separate store, runs the apps and removes the demo. No project path is needed.',
    store: 'Show the store selected for the current project. Use a store on the same volume to enable hard links.',
  },
  'zh-CN': {
    refs: '查询已安装的 pnpm 项目中哪些包被直接或间接使用。--redact 隐藏路径、包名和版本。请勿据此删除仓库文件。 --why 包名 可查看从顶层依赖到目标包的路径示例。',
    install: '在当前项目安装依赖。--offline 需要已缓存的包，--frozen-lockfile 需要 pnpm 锁文件。确认 npm 迁移和备份方案后才能使用 --migrate。 含 pnpm 锁文件的全新部署副本可用 --prod 跳过开发依赖。重装保留原有依赖类别。 --no-optional 按锁文件跳过可选依赖。请在全新副本验证运行时功能。',
    add: '在当前项目添加依赖。-E 固定版本，-D 添加开发依赖，-O 添加可选依赖。',
    import: '把一个 npm 锁文件转换成 pnpm-lock.yaml 供审阅。请在干净副本中运行。已有 pnpm 锁文件会保留。',
    lock: '只生成首份 pnpm 锁文件。请在有 package.json、没有锁文件和 node_modules 的独立项目运行。审阅后可用 n27 install --prod 仅安装运行依赖。离线解析需要缓存的包元数据。',
    demo: '离线对比独立副本和硬链接。N27 会创建临时应用和独立仓库，运行并测量后清理演示目录。无需提供项目路径。',
    store: '显示当前项目选择的共享仓库。使用硬链接时，仓库和项目必须位于同一个卷。',
  },
  'zh-TW': {
    refs: '查詢 pnpm 專案中直接或間接使用的套件。--redact 隱藏路徑、套件名稱和版本。請勿據此刪除儲存區檔案。 --why 套件名 可查看從頂層相依套件到目標套件的路徑範例。',
    install: '在目前專案安裝套件。--offline 需要已快取的套件，--frozen-lockfile 需要 pnpm 鎖定檔。確認 npm 遷移與備份計畫後再使用 --migrate。 含 pnpm 鎖定檔的全新部署副本可用 --prod 略過開發相依套件。重新安裝會保留原有類別。 --no-optional 依鎖定檔略過選用相依套件。請在全新副本驗證執行時功能。',
    add: '在目前專案新增套件。-E 固定版本，-D 新增開發相依套件，-O 新增選用套件。',
    import: '將一份 npm 鎖定檔轉為 pnpm-lock.yaml 以供檢查。請在乾淨的副本中執行。既有的 pnpm 鎖定檔會保留。',
    lock: '只產生第一份 pnpm 鎖定檔。請在有 package.json、沒有鎖定檔和 node_modules 的獨立專案中執行。檢閱後可用 n27 install --prod 僅安裝執行所需的相依套件。離線解析需要快取的套件中繼資料。',
    demo: '離線比較獨立副本與硬連結。N27 會建立暫存應用程式及獨立儲存區，測試後清理示範目錄。無須提供專案路徑。',
    store: '顯示目前專案的共用儲存區。使用硬連結時，儲存區和專案必須位於同一磁碟區。',
  },
  ja: {
    refs: 'pnpm プロジェクトの直接依存と間接依存を調べます。--redact はパス、パッケージ名、バージョンを隠します。この結果だけでストアのファイルを削除しないでください。 --why 名前 で直接依存から対象パッケージまでの経路例を表示します。',
    install: '現在のプロジェクトにインストールします。--offline にはキャッシュ、--frozen-lockfile には pnpm ロックファイルが必要です。npm の移行とバックアップを確認してから --migrate を使用してください。 pnpm ロックファイルのある新しいデプロイ用コピーでは --prod で開発用依存を省けます。再インストール時は既存の依存区分を維持します。 --no-optional はロックファイルを固定し、任意の依存関係を省きます。新しいコピーで動作を確認してください。',
    add: '依存パッケージを追加します。-E でバージョンを固定し、-D で開発用、-O で任意の依存関係を指定します。',
    import: '確認用に npm のロックファイルを pnpm-lock.yaml に変換します。クリーンなコピーで実行してください。既存の pnpm ロックファイルは保持されます。',
    lock: '依存関係をインストールせずに最初の pnpm ロックファイルを作成します。package.json があり、ロックファイルも node_modules もない単独のプロジェクトで実行してください。内容を確認後、n27 install --prod を実行できます。オフラインではキャッシュ済みのメタデータが必要です。',
    demo: 'コピーとハードリンクをオフラインで比較します。専用の一時ストアとアプリを作成し、実行後に片付けます。プロジェクトのパスは不要です。',
    store: '現在のプロジェクトのストアを表示します。ハードリンクには同じボリュームが必要です。',
  },
  de: {
    refs: 'Zeigt direkte und indirekte Abhängigkeiten in pnpm-Projekten. --redact verbirgt Pfade, Namen und Versionen. Lösche aufgrund dieses Berichts keine Dateien. --why NAME zeigt Beispielpfade von direkten Abhängigkeiten zum Paket.',
    install: 'Installiert im aktuellen Projekt. --offline erfordert lokal verfügbare Pakete und --frozen-lockfile eine pnpm-Lockdatei. Prüfe vor --migrate die npm-Migration und die Sicherung. Nutze --prod in einer frischen Bereitstellungskopie mit pnpm-Lockdatei. Die bisherige Paketauswahl bleibt bei einer Neuinstallation erhalten. --no-optional lässt optionale Pakete bei fester Lockdatei aus. Prüfe die Anwendung in einer frischen Kopie.',
    add: 'Fügt eine Abhängigkeit hinzu. -E fixiert die Version, -D markiert Entwicklungsabhängigkeiten und -O optionale Pakete.',
    import: 'Konvertiert eine npm-Lockdatei zur Prüfung in pnpm-lock.yaml. Verwende eine saubere Kopie. Vorhandene pnpm-Lockdateien bleiben erhalten.',
    lock: 'Erstellt die erste pnpm-Lockdatei ohne Installation. Verwende ein eigenständiges Projekt mit package.json, ohne Lockdateien und ohne node_modules. Prüfe das Ergebnis vor n27 install --prod. Offline werden zwischengespeicherte Metadaten benötigt.',
    demo: 'Vergleicht Kopien und Hardlinks offline. N27 erstellt temporäre Apps mit einem eigenen Speicher und entfernt sie nach dem Test. Kein Projektpfad erforderlich.',
    store: 'Zeigt den Speicher des aktuellen Projekts. Für Hardlinks müssen beide auf demselben Volume liegen.',
  },
  es: {
    refs: 'Busca dependencias directas e indirectas en proyectos pnpm. --redact oculta rutas, nombres y versiones. Evita eliminar archivos basándote en este informe. --why NOMBRE muestra rutas de ejemplo desde las dependencias directas.',
    install: 'Instala en el proyecto actual. --offline requiere paquetes en caché y --frozen-lockfile un archivo de bloqueo de pnpm. Revisa la migración y la copia de seguridad antes de usar --migrate. Usa --prod en una copia limpia para el despliegue con el archivo de bloqueo de pnpm. Al reinstalar se mantienen las categorías anteriores. --no-optional omite dependencias opcionales sin cambiar el archivo de bloqueo. Prueba la aplicación en una copia limpia.',
    add: 'Añade una dependencia. -E fija la versión, -D añade una dependencia de desarrollo y -O una opcional.',
    import: 'Convierte un archivo de bloqueo de npm en pnpm-lock.yaml para revisarlo. Usa una copia limpia. Se conserva cualquier archivo de bloqueo de pnpm existente.',
    lock: 'Crea el primer archivo de bloqueo de pnpm sin instalar dependencias. Usa un proyecto independiente con package.json, sin archivos de bloqueo ni node_modules. Revisa el resultado antes de ejecutar n27 install --prod. Sin conexión se necesitan metadatos en caché.',
    demo: 'Compara copias y enlaces físicos sin conexión. N27 crea aplicaciones temporales y un almacén independiente, ejecuta las pruebas y limpia la carpeta. No hace falta un proyecto.',
    store: 'Muestra el almacén del proyecto. Para usar enlaces duros, el proyecto y el almacén deben estar en el mismo volumen.',
  },
  fr: {
    refs: 'Repère les dépendances directes et indirectes des projets pnpm. --redact masque les chemins, noms et versions. Ne supprimez aucun fichier en vous fiant à ce rapport. --why NOM affiche des exemples de chemins depuis les dépendances directes.',
    install: 'Installe dans le projet actuel. --offline exige des paquets en cache et --frozen-lockfile un fichier de verrouillage pnpm. Vérifiez la migration npm et la sauvegarde avant --migrate. Utilisez --prod dans une copie de déploiement vierge avec un fichier de verrouillage pnpm. La réinstallation conserve les catégories précédentes. --no-optional ignore les dépendances facultatives sans modifier le fichier de verrouillage. Testez l’application dans une copie vierge.',
    add: 'Ajoute une dépendance. -E fixe la version, -D ajoute une dépendance de développement et -O une dépendance facultative.',
    import: 'Convertit un fichier de verrouillage npm en pnpm-lock.yaml pour examen. Utilisez une copie propre. Un fichier pnpm existant est conservé.',
    lock: 'Crée le premier fichier de verrouillage pnpm sans installer les dépendances. Choisissez un projet autonome avec package.json, sans fichier de verrouillage ni node_modules. Vérifiez le résultat avant n27 install --prod. Hors ligne, les métadonnées doivent déjà être en cache.',
    demo: 'Compare les copies et les liens physiques hors ligne. N27 crée des applications temporaires et un dépôt dédié, puis supprime la démonstration après le test. Aucun chemin de projet requis.',
    store: 'Affiche le magasin du projet. Les liens physiques nécessitent que le projet et le magasin partagent le même volume.',
  },
  ru: {
    refs: 'Показывает прямые и транзитивные зависимости проектов pnpm. --redact скрывает пути, имена и версии. Не удаляйте файлы на основании этого отчёта. --why ИМЯ показывает примеры цепочек от прямых зависимостей до пакета.',
    install: 'Устанавливает зависимости текущего проекта. Для --offline нужен заполненный кэш, для --frozen-lockfile нужен файл блокировки pnpm. До --migrate проверьте план переноса npm и резервную копию. Для новой копии развёртывания с файлом блокировки pnpm используйте --prod. Повторная установка сохраняет выбранные категории зависимостей. --no-optional пропускает необязательные зависимости, сохраняя файл блокировки. Проверьте работу приложения в чистой копии.',
    add: 'Добавляет зависимость. -E фиксирует версию, -D указывает зависимость для разработки, -O указывает необязательную зависимость.',
    import: 'Преобразует один файл блокировки npm в pnpm-lock.yaml для проверки. Запускайте на чистой копии. Существующий файл pnpm сохраняется.',
    lock: 'Создаёт первый файл блокировки pnpm без установки зависимостей. Нужен отдельный проект с package.json, без файлов блокировки и node_modules. Проверьте результат перед запуском n27 install --prod. В автономном режиме нужны метаданные из кеша.',
    demo: 'Сравнивает копии и жёсткие ссылки без сети. N27 создаёт временные приложения с отдельным хранилищем, запускает их и удаляет демонстрацию. Путь к проекту не нужен.',
    store: 'Показывает хранилище проекта. Для жёстких ссылок проект и хранилище должны находиться на одном томе.',
  },
};

export const topics = Object.fromEntries(Object.entries(checkTopics).map(([lang, messages]) =>
  [lang, { ...messages, ...engineTopics[lang] }]));
