import { createInterface } from 'node:readline/promises';
import { relative, resolve } from 'node:path';
import { prepare } from '../share/optimize.mjs';
import { bytes } from './audit.mjs';

export const optimizeUsage = 'n27 optimize <folder> [--exclude DIR]... [--min-bytes N] [--cross-version] [--native] [--allow-foreign-owner] [--trust-repo DIR]... [--backup DIR | --undo DIR] [--preview | --apply --confirm ID] [--accept-partial] [--paths] [--package-names] [--json] [--progress]';
const flags = new Map(Object.entries({
  '--preview': 'preview', '--apply': 'apply', '--accept-partial': 'acceptPartial', '--cross-version': 'crossVersion',
  '--native': 'native', '--allow-foreign-owner': 'allowForeignOwner', '--paths': 'paths',
  '--package-names': 'packageNames', '--json': 'json', '--progress': 'progress',
}));
const values = new Map(Object.entries({
  '--exclude': 'exclude', '--trust-repo': 'trustRepo', '--min-bytes': 'minBytes',
  '--backup': 'backup', '--undo': 'undo', '--confirm': 'confirm',
}));

export function parseOptimize(args) {
  const options = {};
  const valid = value => value?.trim() && !value.startsWith('-') && !/[\x00-\x1f]/.test(value);
  const invalid = () => { throw new Error('Usage: ' + optimizeUsage); };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i], flag = flags.get(arg), key = values.get(arg);
    if (flag && !options[flag]) options[flag] = true;
    else if (key) {
      const value = args[++i];
      if (!valid(value)) invalid();
      if (key === 'exclude' || key === 'trustRepo') (options[key] ??= []).push(value);
      else if (Object.hasOwn(options, key)) invalid();
      else options[key] = value;
    } else if (valid(arg) && !options.root) options.root = resolve(arg);
    else invalid();
  }
  if (!options.root || (options.preview && options.apply) || !!options.confirm !== !!options.apply ||
      (options.confirm && !/^[a-f0-9]{64}$/.test(options.confirm)) ||
      (options.undo && (options.backup || options.minBytes || options.native || options.crossVersion))) invalid();
  if (options.minBytes && (!/^[1-9][0-9]{0,7}$/.test(options.minBytes) || Number(options.minBytes) > 67108864)) invalid();
  options.minBytes = Number(options.minBytes ?? 4096);
  return options;
}

function size(value) {
  if (value === null) return '—';
  return BigInt(value) < 0n ? '-' + bytes(-BigInt(value)) : bytes(value);
}

function format(r, backup, zh) {
  const msg = (en, cn) => zh ? cn : en;
  const undo = r.operation === 'undo';
  const output = [
    'N27 · ' + r.operation + ' · ' + (r.preview ? msg('Preview', '预览') : msg('Verified', '已验证')),
    msg('Discovered / installed / involved', '发现项目 / 实体安装 / 实际参与') +
      '   ' + [r.discovered, r.installed, r.involved].join(' / '),
    msg('Unavailable / skipped links', '无法访问 / 跳过链接') + '   ' + r.skipped.unavailable + ' / ' + r.skipped.links,
    msg('File paths / contents', '文件路径数 / 文件长度') + '   ' + r.files + ' / ' + size(r.bytes),
  ];
  if (r.partial) output.push(msg('Partial scan. Only available projects are included.', '扫描不完整，仅处理可访问的项目。'));
  for (const row of r.details ?? []) output.push('  ' + JSON.stringify(row.path) + '   ' + (row.skip ?? 'eligible'));
  for (const row of r.topPackages) if (row.name) output.push('  ' + row.name + '   ' + size(row.bytes));
  if (!undo) {
    output.push(msg('Selected allocation', '候选副本分配量') + '   ' + size(r.allocatedBytes),
      msg('Estimated recovery length', '预计恢复文件长度') + '   ' + size(r.estimatedRecoveryBytes),
      msg('Estimated difference after recovery data', '扣除恢复数据的估算差额') + '   ' + size(r.estimatedNetBytes));
  }
  if (r.stats.foreignOwner) output.push(msg('Undo assigns new copies the default owner of the current Windows process.',
    '撤销时，独立副本将使用当前 Windows 进程的默认所有者。'));
  if (r.stats.drift) output.push(msg('Changed or external links skipped', '跳过变化或外部链接') + '   ' + r.stats.drift);
  if (r.files && r.preview) {
    output.push(msg('Recovery folder', '恢复目录') + '   ' + JSON.stringify(relative(process.cwd(), backup) || '.'),
      msg('Plan ID', '计划编号') + '   ' + r.planId);
    if (!undo) output.push(msg('Hard links share in-place edits. Stop installers and writers. Free space may vary.',
      '直接写入会影响全部硬链接。请先停止安装和写入。实际可用空间会有差异。'));
  } else if (!r.preview) {
    output.push(msg('Verified replacements', '已校验替换') + '   ' + r.completed,
      msg('Selected allocation before / after', '所选文件分配量，处理前 / 后') + '   ' + size(r.allocationBefore) + ' / ' + size(r.allocationAfter),
      msg('Allocation reduction including new recovery data', '计入新增恢复数据后的分配量减少') + '   ' + size(r.netAllocationReduction),
      msg('Observed change in volume free space', '观测到的卷可用空间变化') + '   ' + size(r.observedFreeChange),
      msg('Keep the recovery folder', '请保留恢复目录') + '   ' + JSON.stringify(backup));
  }
  return output.join('\n');
}

export async function runOptimize(args, input = process.stdin, output = process.stdout) {
  const options = parseOptimize(args);
  const zh = /^zh/i.test(process.env.N27_LANG ?? Intl.DateTimeFormat().resolvedOptions().locale);
  const interactive = input.isTTY && output.isTTY && !options.json && !options.preview && !options.apply;
  const write = text => output.write(text + '\n');
  try {
    const { summary, execute, backup } = await prepare(options, phase => {
      if (options.progress) console.error('[n27] ' + phase);
    });
    let result = summary;
    if (interactive && summary.files) {
      write(format(summary, backup, zh));
      const prompt = createInterface({ input, output });
      try {
        const answer = await prompt.question(zh ? '确认执行以上计划？输入 YES 继续，直接回车取消。 ' :
          'Apply this exact plan? Type YES to proceed or press Enter to cancel. ');
        if (answer === 'YES') result = execute(summary.planId, true);
        else write(zh ? '已取消，未修改文件。' : 'Cancelled. No changes.');
      } finally { prompt.close(); }
    } else if (options.apply) result = execute(options.confirm, options.acceptPartial);
    if (!interactive || result !== summary || !summary.files) {
      write(options.json ? JSON.stringify(result, null, 2) : format(result, backup, zh));
    }
    if (summary.partial || summary.stats.drift) process.exitCode = 2;
  } catch (error) {
    if (error.code || error.path || error instanceof TypeError || error instanceof SyntaxError) {
      throw new Error('Optimize stopped. Check physical directories, permissions and lockfiles. Keep any recovery data.');
    }
    throw error;
  }
}
