import { createInterface } from 'node:readline/promises';
import { relative, resolve } from 'node:path';
import { prepare } from '../share/optimize.mjs';
import { bytes } from './audit.mjs';

export const optimizeUsage = 'n27 optimize <folder> [--exclude DIR]... [--min-bytes N] [--deep | --personal [--consolidate] [--personal-store DIR] | --compress [--unique-only]] [--cross-version] [--native] [--allow-foreign-owner] [--trust-repo DIR]... [--backup DIR | --undo DIR] [--preview | --apply --confirm ID] [--accept-partial] [--paths] [--package-names] [--json] [--progress]';
const flags = new Map(Object.entries({
  '--preview': 'preview', '--apply': 'apply', '--accept-partial': 'acceptPartial', '--cross-version': 'crossVersion',
  '--deep': 'deep', '--personal': 'personal', '--consolidate': 'consolidate', '--compress': 'compress', '--unique-only': 'uniqueOnly',
  '--native': 'native', '--allow-foreign-owner': 'allowForeignOwner', '--paths': 'paths',
  '--package-names': 'packageNames', '--json': 'json', '--progress': 'progress',
}));
const values = new Map(Object.entries({
  '--exclude': 'exclude', '--trust-repo': 'trustRepo', '--min-bytes': 'minBytes',
  '--personal-store': 'personalStore', '--backup': 'backup', '--undo': 'undo', '--confirm': 'confirm',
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
      (options.uniqueOnly && !options.compress) || (options.personalStore && !options.personal) ||
      (options.consolidate && (!options.personal || options.undo)) ||
      (options.personal && (options.deep || options.compress || options.allowForeignOwner || options.crossVersion)) ||
      (options.compress && (options.deep || options.allowForeignOwner || options.crossVersion)) ||
      (options.undo && (options.backup || options.minBytes || options.native || options.crossVersion || options.deep || options.uniqueOnly))) invalid();
  if (options.minBytes && (!/^[1-9][0-9]{0,7}$/.test(options.minBytes) || Number(options.minBytes) > 67108864)) invalid();
  options.minBytes = Number(options.minBytes ?? (options.personal ? 1 : 4096));
  return options;
}

function size(value) {
  if (value === null) return '—';
  return BigInt(value) < 0n ? '-' + bytes(-BigInt(value)) : bytes(value);
}

function format(r, backup, zh, store) {
  const msg = (en, cn) => zh ? cn : en;
  const undo = r.operation === 'undo' || r.operation === 'decompress';
  const output = [
    'N27 · ' + r.operation + ' · ' + (r.preview ? msg('Preview', '预览') : msg('Verified', '已验证')),
    msg('Discovered / installed / involved', '发现项目 / 实体安装 / 实际参与') +
      '   ' + [r.discovered, r.installed, r.involved].join(' / '),
    msg('Unavailable / skipped links', '无法访问 / 跳过链接') + '   ' + r.skipped.unavailable + ' / ' + r.skipped.links,
    msg('File paths / contents', '文件路径数 / 文件长度') + '   ' + r.files + ' / ' + size(r.bytes),
  ];
  if (r.partial) output.push(msg('Partial scan. Only available projects are included.', '扫描不完整，仅处理可访问的项目。'));
  if (r.personal) {
    output.push(msg('Personal store', '个人共享仓库') + '   ' + JSON.stringify(store));
    if (r.consolidate && !undo) {
      output.push(msg('Source file IDs / linked IDs / linked paths', '源文件 ID / 旧硬链接 ID / 旧链接路径') +
        '   ' + [r.sourceFiles, r.linkedSources, r.linkedPaths].join(' / '),
        msg('Paths in incomplete families (including store links)', '链接未全部入选的路径（含已入库）') + '   ' + r.stats.outsideSelection);
      if (!r.preview) output.push(msg('Consolidated IDs / paths', '已迁入的旧硬链接 ID / 路径') +
        '   ' + r.consolidatedSources + ' / ' + r.consolidatedPaths);
    }
    if (r.consolidate && r.files) output.push(msg(
      'Keep the new index. Undo makes independent copies. Old link groups and file IDs cannot be restored.',
      '请保留新索引。撤销会拆成独立副本，无法恢复原硬链接关系和文件 ID。'));
    if (undo) output.push(msg('Verified objects / already independent', '已核对仓库文件 / 已独立的路径') +
      '   ' + r.groups + ' / ' + r.stats.independent);
    else output.push(msg('New / reused objects', '新建 / 复用的仓库文件') + '   ' + r.newObjects + ' / ' + r.stats.reusedObjects,
      msg('Estimated new store allocation', '预计仓库新增占用') + '   ' + size(r.estimatedStoreAllocation),
      msg('Access failures / already linked / compressed', '权限不足或占用 / 已链接 / 已压缩') + '   ' +
      [r.stats.access, r.stats.linked, r.stats.compressed].join(' / '),
      msg('Unsupported metadata / special files / no allocated blocks', '不支持的元数据 / 特殊文件 / 未独占磁盘块') +
      '   ' + [r.stats.metadata, r.stats.special, r.stats.resident].join(' / '));
    if (undo && r.stats.access) output.push(msg('Access failures', '权限不足或占用') + '   ' + r.stats.access);
    output.push((undo ? msg('Estimated space for independent files', '拆分预计需要空间') : msg('Estimated allocation reduction', '预计分配量减少')) +
      '   ' + size(undo ? -BigInt(r.estimatedAllocationReduction) : r.estimatedAllocationReduction));
    if (!r.preview) output.push(msg('Selected store allocation before / after', '涉及的仓库文件占用，处理前 / 后') +
      '   ' + size(r.storeAllocationBefore) + ' / ' + size(r.storeAllocationAfter));
    if (r.skippedWrites) output.push(msg('Skipped writes', '跳过写入') + '   ' + r.skippedWrites);
  }
  if (r.compression) {
    output.push(r.uniqueOnly ? msg('Independent static files', '独立静态文件') : msg('Files in duplicate groups', '重复组内的文件'));
    if (undo) {
      output.push(msg('Already uncompressed', '已处于未压缩状态') + '   ' + r.stats.alreadyRestored,
        msg('Estimated space for decompression', '解压预计需要空间') + '   ' + size(-BigInt(r.estimatedAllocationReduction)));
    } else {
      output.push(msg('Skipped hard-linked files / already compressed / no gain', '跳过硬链接 / 已压缩 / 无预期收益') + '   ' +
        [r.stats.linked, r.stats.compressed, r.stats.noGain].join(' / '),
        msg('Estimated allocation reduction', '预计分配量减少') + '   ' + size(r.estimatedAllocationReduction));
    }
    if (r.stats.access || r.stats.metadata) output.push(msg('Unreadable / unsupported metadata', '无法读取 / 不支持的元数据') +
      '   ' + [r.stats.access, r.stats.metadata].join(' / '));
    if (r.skippedNoGain || r.skippedWrites) output.push(msg('Reverted without gain / unable to write', '无收益已还原 / 无法写入') +
      '   ' + [r.skippedNoGain, r.skippedWrites].join(' / '));
  }
  if (r.deep) output.push(msg('Nested / within one project / matching assets at other paths',
    '涉及嵌套安装 / 同项目内 / 不同路径的相同资源') + '   ' +
    [r.stats.nested, r.stats.withinProject, r.stats.relocatedAssets].join(' / '));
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
    if (r.personal) output.push(undo ?
      msg('Independent copies inherit local permissions. Original owners are not restored.', '拆分后副本继承所在目录的权限，不恢复原所有者。') :
      msg('Private files use your account and block in-place writes. Other accounts may lose access. Stop writers and keep the store and index.',
        '共享文件使用当前账户的私有权限，禁止原地写入。其他账户可能失去访问权。请停止写入，保留仓库及索引。'));
    else if (r.compression && undo) output.push(msg('Stop writers and leave free space for decompression. Keep the index.',
      '请停止其他写入，预留解压所需空间并保留恢复索引。'));
    else if (r.compression) output.push(msg('NTFS compression may use more CPU. Stop writers. Reverse with --compress --undo DIR.',
      'NTFS 压缩可能增加 CPU 开销。请先停止其他写入。可用 --compress --undo DIR 解压。'));
    else if (!undo) output.push(msg('Hard links share in-place edits. Stop installers and writers. Free space may vary.',
      '直接写入会影响全部硬链接。请先停止安装和写入。实际可用空间会有差异。'));
  } else if (!r.preview) {
    output.push((r.compression ? msg('Verified changes', '已校验变更') : msg('Verified replacements', '已校验替换')) + '   ' + r.completed,
      msg('Selected allocation before / after', '所选文件分配量，处理前 / 后') + '   ' + size(r.allocationBefore) + ' / ' + size(r.allocationAfter),
      undo ? msg('Allocation increase', '分配量增加') + '   ' + (r.netAllocationReduction === null ? '—' : size(-BigInt(r.netAllocationReduction))) :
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
    const preparePlan = options.personal ? (await import('../share/personal.mjs')).preparePersonal :
      options.compress ? (await import('../share/compress.mjs')).prepareCompression : prepare;
    const { summary, execute, backup, store } = await preparePlan(options, phase => {
      if (options.progress) console.error('[n27] ' + phase);
    });
    let result = summary;
    if (interactive && summary.files) {
      write(format(summary, backup, zh, store));
      const prompt = createInterface({ input, output });
      try {
        const answer = await prompt.question(zh ? '确认执行以上计划？输入 YES 继续，直接回车取消。 ' :
          'Apply this exact plan? Type YES to proceed or press Enter to cancel. ');
        if (answer === 'YES') result = execute(summary.planId, true);
        else write(zh ? '已取消，未修改文件。' : 'Cancelled. No changes.');
      } finally { prompt.close(); }
    } else if (options.apply) result = execute(options.confirm, options.acceptPartial);
    if (!interactive || result !== summary || !summary.files) {
      write(options.json ? JSON.stringify(result, null, 2) : format(result, backup, zh, store));
    }
    if (result.partial || result.stats.drift) process.exitCode = 2;
  } catch (error) {
    if (error.code || error.path || error instanceof TypeError || error instanceof SyntaxError) {
      throw new Error('Optimize stopped. Check physical directories, permissions and lockfiles. Keep any recovery data.');
    }
    throw error;
  }
}
