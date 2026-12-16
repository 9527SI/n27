import { selectLocale } from '../locale.mjs';
import { methodUsage } from './import-method.mjs';
import { skillUsage } from './skill.mjs';
import { scanUsage } from './scan.mjs';
import { shareUsage } from './share.mjs';
import { optimizeUsage } from './optimize.mjs';
import { auditUsage } from './audit.mjs';
import { backupsUsage } from './backups.mjs';
import { doctorUsage } from './doctor.mjs';
import { lockUsage } from './lock.mjs';
import { runtimeUsage } from './runtime.mjs';
import { refsUsage } from '../refs/index.mjs';
import { examples, topics } from './help-topics.mjs';

const commands = {
  install: 'n27 install [--prod] [--no-optional] [--frozen-lockfile] [--offline] [--import-method MODE] [--report-reuse] | n27 install --migrate [--import-method MODE] [--report-reuse]',
  add: 'n27 add <package[@version]|./local-dir|./local.tgz> [-E] [-D|-O] [--offline] [--import-method MODE] [--report-reuse]',
  import: 'n27 import',
  lock: lockUsage,
  runtime: runtimeUsage,
  demo: 'n27 demo [--share] [--json]',
  scan: scanUsage,
  share: shareUsage,
  optimize: optimizeUsage,
  skill: skillUsage,
  audit: auditUsage,
  backups: backupsUsage,
  doctor: doctorUsage,
  refs: refsUsage,
  store: 'n27 store path',
};
export const hasHelp = command => Object.hasOwn(commands, command);
const usage = [...Object.values(commands), 'n27 help [command] [locale]', 'n27 --version'];
const messages = {
  "en": [
    "N27 may use an absolute store path on the same volume via N27_STORE_DIR.",
    "Install scripts are disabled. Test in a clean checkout first."
  ],
  "zh-CN": [
    "N27_STORE_DIR 可指定同卷的共享仓库绝对路径。",
    "安装默认禁用生命周期脚本。请先在干净副本测试。"
  ],
  "zh-TW": [
    "N27_STORE_DIR 可設定同磁碟區共用儲存區的絕對路徑。",
    "安裝時停用生命週期指令碼。請先使用乾淨副本測試。"
  ],
  "ja": [
    "N27_STORE_DIR で同じボリューム上の共有ストアの絶対パスを指定できます。",
    "インストール時のスクリプトは無効です。まずクリーンな作業コピーで試してください。"
  ],
  "de": [
    "Mit N27_STORE_DIR lässt sich ein absoluter Speicherpfad auf demselben Volume angeben.",
    "Installationsskripte sind deaktiviert. Zuerst in einer sauberen Arbeitskopie testen."
  ],
  "es": [
    "N27_STORE_DIR permite indicar la ruta absoluta del almacén en el mismo volumen.",
    "Los scripts de instalación están desactivados. Prueba primero en una copia limpia."
  ],
  "fr": [
    "N27_STORE_DIR peut indiquer un chemin absolu vers le magasin sur le même volume.",
    "Les scripts d’installation sont désactivés. Testez d’abord dans une copie de travail propre."
  ],
  "ru": [
    "N27_STORE_DIR задаёт абсолютный путь к хранилищу на том же томе.",
    "Скрипты установки отключены. Сначала проверьте работу в чистой копии проекта."
  ]
};
const codes = Object.keys(messages);
export function helpText(version, lang, command) {
  const code = selectLocale(lang, codes);
  if (hasHelp(command)) {
    const lines = ['N27 ' + version, '  ' + commands[command], '', topics[code][command], '',
      ...examples[command].map(line => '  ' + line)];
    if (['add', 'install', 'runtime'].includes(command)) lines.push('', '  ' + methodUsage);
    if (['add', 'install', 'import', 'lock', 'runtime'].includes(command)) lines.push('', ...messages[code]);
    return lines.join('\n');
  }
  return ['N27 ' + version, ...usage.map(s => '  ' + s), '',
    ...messages[code], '', 'Locales: ' + codes.join(', ')].join('\n');
}
