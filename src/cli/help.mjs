import { auditUsage } from './audit.mjs';
import { doctorUsage } from './doctor.mjs';
import { refsUsage } from '../refs/index.mjs';

const usage = [
  'n27 install [--frozen-lockfile] [--offline] [--migrate]',
  'n27 add <package[@version]|./local-dir|./local.tgz> [-E|-D|-O]',
  'n27 import',
  auditUsage,
  doctorUsage,
  refsUsage,
  'n27 store path',
  'n27 help [locale]',
  'n27 --version',
];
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
export function helpText(version, lang) {
  const value = String(lang ?? '').replaceAll('_', '-').toLowerCase();
  const exact = codes.find(code => code.toLowerCase() === value);
  const base = value.split('-')[0];
  const code = exact ?? (['zh-hant','zh-hk','zh-mo'].includes(value) ? 'zh-TW' : base === 'zh' ? 'zh-CN' : codes.includes(base) ? base : 'en');
  return ['N27 ' + version, ...usage.map(s => '  ' + s), '',
    ...messages[code], '', 'Locales: ' + codes.join(', ')].join('\n');
}
