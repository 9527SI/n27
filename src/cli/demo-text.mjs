import { selectLocale } from '../locale.mjs';

const messages = {
  en: {
    title: 'Offline demo',
    setup: 'Two apps per method, one local package and the same lockfile. Each app returned 42.',
    columns: ['Copy', 'Hard link'],
    rows: ['By file ID', 'Shared between apps', 'Shared with the store', 'Extra copies', 'Separate copies matching the store'],
    difference: 'Difference by file ID',
    unavailable: 'The temporary volume does not support hard links. Only copies were measured.',
    scope: 'Only the example package is counted. Actual disk allocation varies.',
    next: 'Check two projects in read-only mode',
  },
  'zh-CN': {
    title: '离线演示',
    setup: '每组两个应用，使用同一个本地包和锁文件。所有应用均返回 42。',
    columns: ['独立副本', '硬链接'],
    rows: ['按文件 ID 去重', '两个应用共享', '与仓库共享', '额外副本', '与仓库同内容的独立副本'],
    difference: '按文件 ID 去重后的差值',
    unavailable: '临时目录所在的卷不支持硬链接，本次仅测量独立副本。',
    scope: '仅统计示例包，磁盘实际分配的空间可能不同。',
    next: '只读检查两个项目',
  },
  'zh-TW': {
    title: '離線示範',
    setup: '每組兩個應用程式，使用同一個本機套件和鎖定檔。所有程式均傳回 42。',
    columns: ['獨立副本', '硬式連結'],
    rows: ['依檔案 ID 去重', '兩個程式共用', '與儲存區共用', '額外副本', '與儲存區內容相同的獨立副本'],
    difference: '依檔案 ID 去重後的差值',
    unavailable: '暫存目錄所在的磁碟區不支援硬式連結，本次只測量獨立副本。',
    scope: '僅計入範例套件，實際配置的磁碟空間可能不同。',
    next: '以唯讀模式檢查兩個專案',
  },
  ja: {
    title: 'オフラインデモ',
    setup: '各方式で 2 つのアプリが同じローカルパッケージとロックファイルを使い、すべて 42 を返しました。',
    columns: ['コピー', 'ハードリンク'],
    rows: ['ファイル ID ごとの合計', 'アプリ間で共有', 'ストアと共有', '余分なコピー', 'ストアと同じ内容の別ファイル'],
    difference: 'ファイル ID ごとの合計の差',
    unavailable: '一時領域でハードリンクを使えないため、コピーだけを測定しました。',
    scope: '対象はサンプルパッケージのみです。実際のディスク割り当ては異なる場合があります。',
    next: '2 つのプロジェクトを読み取り専用で調べる',
  },
  de: {
    title: 'Offline-Demo',
    setup: 'Zwei Apps pro Methode, ein lokales Paket und dieselbe Sperrdatei. Jede App gab 42 zurück.',
    columns: ['Kopie', 'Hardlink'],
    rows: ['Nach Datei-ID', 'Von beiden Apps genutzt', 'Mit dem Speicher geteilt', 'Zusätzliche Kopien', 'Separate Kopien mit gleichem Inhalt wie im Speicher'],
    difference: 'Differenz nach Datei-ID',
    unavailable: 'Das temporäre Laufwerk unterstützt keine Hardlinks. Nur Kopien wurden gemessen.',
    scope: 'Die Werte gelten nur für das Beispielpaket. Die tatsächliche Speicherbelegung kann abweichen.',
    next: 'Zwei Projekte schreibgeschützt prüfen',
  },
  es: {
    title: 'Demostración sin conexión',
    setup: 'Dos aplicaciones por método, un paquete local y el mismo archivo de bloqueo. Todas devolvieron 42.',
    columns: ['Copia', 'Enlace físico'],
    rows: ['Por ID de archivo', 'Compartido entre aplicaciones', 'Compartido con el almacén', 'Copias adicionales', 'Copias idénticas a archivos del almacén'],
    difference: 'Diferencia por ID de archivo',
    unavailable: 'El volumen temporal no admite enlaces físicos. Solo se midieron las copias.',
    scope: 'Solo se cuenta el paquete de ejemplo. El espacio asignado en disco puede variar.',
    next: 'Revisar dos proyectos en modo de solo lectura',
  },
  fr: {
    title: 'Démo hors ligne',
    setup: 'Deux applications par méthode, un paquet local et le même fichier de verrouillage. Toutes ont renvoyé 42.',
    columns: ['Copie', 'Lien physique'],
    rows: ['Par identifiant de fichier', 'Partagé entre applications', 'Partagé avec le dépôt', 'Copies supplémentaires', 'Copies identiques aux fichiers du dépôt'],
    difference: 'Écart par identifiant de fichier',
    unavailable: 'Le volume temporaire ne prend pas en charge les liens physiques. Seules les copies ont été mesurées.',
    scope: 'Seul le paquet de démonstration est compté. L’espace alloué sur disque peut varier.',
    next: 'Examiner deux projets en lecture seule',
  },
  ru: {
    title: 'Автономная демонстрация',
    setup: 'По два приложения на каждый способ. Локальный пакет и файл блокировки совпадают. Все приложения вернули 42.',
    columns: ['Копия', 'Жёсткая ссылка'],
    rows: ['По ID файла', 'Общие для приложений', 'Общие с хранилищем', 'Лишние копии', 'Отдельные копии файлов хранилища'],
    difference: 'Разница по ID файла',
    unavailable: 'Временный том не поддерживает жёсткие ссылки. Измерены только копии.',
    scope: 'Учтён только демонстрационный пакет. Фактическое место на диске может отличаться.',
    next: 'Проверить два проекта в режиме чтения',
  },
};

const fields = ['uniqueFileBytes', 'sharedBytes', 'storeSharedBytes', 'duplicateBytes', 'storeCopyBytes'];
// Only Han and kana in the fixed column titles occupy two terminal cells.
const width = text => text.replace(/[\p{Script=Han}\p{Script=Katakana}ー]/gu, '  ').length;

export function printDemo(report, language = process.env.N27_LANG) {
  const locale = selectLocale(language, Object.keys(messages));
  const t = messages[locale];
  const formatter = new Intl.NumberFormat(locale);
  const bytes = value => formatter.format(BigInt(value)) + ' B';
  const groups = report.hardlink ? [report.copy, report.hardlink] : [report.copy];
  const columns = groups.map((group, index) => {
    const cells = [t.columns[index], ...fields.map(key => bytes(group[key]))];
    const longest = Math.max(...cells.map(width));
    return cells.map(text => ' '.repeat(longest - width(text)) + text);
  });
  const table = ['', ...t.rows].map((label, index) =>
    [...columns.map(column => column[index]), label].join('   ').trimEnd());
  return [
    'N27 · ' + t.title, t.setup, '', ...table, '',
    report.hardlink ? t.difference + '   ' + bytes(report.uniqueFileDifferenceBytes) : t.unavailable,
    t.scope, '', t.next, '  n27 audit --links-only --project-sharing ./web ./api',
  ].join('\n');
}
